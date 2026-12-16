// Settings → Notifications (spec 059): the notifiers with what each can do and its last delivery
// (and a "Send a test" button), the routes, the senders and the detectors, as the server reports
// them. Nothing here is a secret: the view carries names, kinds and times only. The section is
// hidden when the deployment has no alerts.
import type { DetectorView, NotificationSettingsView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { LearnedBaseline } from "~/components/learned-baseline";
import { getNotificationSettings, sendTestNotification } from "~/lib/api";
import { entityLabel } from "~/lib/health";
import { COULD_NOT_BE_READ, notificationsState } from "~/lib/settings-states";
import { DetailList, RowDialog, SettingsRow, SettingsRows } from "./settings-row";
import { useReportSettingsSection } from "./settings-shell";

const OUTCOME_STATE = { sent: "succeeded", failed: "failed" } as const;

const matchText = (m: NotificationSettingsView["routes"][number]["match"]): string => {
  const parts = [
    m.severity?.length ? `severity ${m.severity.join(", ")}` : null,
    m.entityPrefix?.length ? `entity ${m.entityPrefix.join(", ")}` : null,
    m.sender?.length ? `sender ${m.sender.join(", ")}` : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join("; ") : "everything";
};

const capabilityText = (c: { actions: boolean; priority: boolean; markdown: boolean }): string => {
  const on = [
    c.actions ? "buttons" : null,
    c.priority ? "priority" : null,
    c.markdown ? "markdown" : null,
  ].filter((p): p is string => p !== null);
  return on.length > 0 ? on.join(", ") : "plain text";
};

const paramsText = (d: DetectorView): string =>
  Object.entries(d.params)
    .map(([k, v]) => `${k} ${String(v)}`)
    .join(", ");

export function NotificationsView({
  settings,
  csrf,
  onTest = sendTestNotification,
}: {
  settings: NotificationSettingsView;
  csrf: string | null;
  onTest?: typeof sendTestNotification;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [details, setDetails] = useState<{
    kind: "notifier" | "route" | "sender" | "detector";
    name: string;
  } | null>(null);
  const notifier = settings.notifiers.find((x) => x.name === details?.name);
  const route = settings.routes.find((x) => x.name === details?.name);
  const sender = settings.senders.find((x) => x.name === details?.name);
  const detector = settings.detectors.find((x) => x.name === details?.name);

  async function test(name: string) {
    setBusy(name);
    setMessage(null);
    try {
      const r = await onTest(name, csrf);
      setMessage(
        r.outcome === "sent"
          ? `A test push was sent through ${name}.`
          : `The test push through ${name} failed${r.error ? ` (${r.error})` : ""}.`,
      );
    } catch (e) {
      setMessage(
        `The test push through ${name} could not be requested: ${e instanceof Error ? e.message : "error"}`,
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="notif-notifiers" className="space-y-2">
        <h3 id="notif-notifiers" className="text-sm font-semibold">
          Notifiers
        </h3>
        {settings.notifiers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No notifier is configured.</p>
        ) : (
          <SettingsRows label="Notifiers">
            {settings.notifiers.map((n) => (
              <SettingsRow
                key={n.name}
                name={n.name}
                state={
                  n.lastDelivery
                    ? `Last delivery ${n.lastDelivery.outcome === "sent" ? "sent" : "failed"}, ${formatTime(n.lastDelivery.at)}.`
                    : "Nothing sent yet."
                }
                mark={n.lastDelivery?.outcome === "failed" ? "fail" : null}
                markText="Failed"
                actions={
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy !== null}
                      aria-label={`Send a test through ${n.name}`}
                      onClick={() => void test(n.name)}
                    >
                      Send a test
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Details of notifier ${n.name}`}
                      onClick={() => setDetails({ kind: "notifier", name: n.name })}
                    >
                      Details
                    </Button>
                  </>
                }
              />
            ))}
          </SettingsRows>
        )}
        {message ? (
          <p role="status" className="text-sm">
            {message}
          </p>
        ) : null}
      </section>

      <section aria-labelledby="notif-routes" className="space-y-2">
        <h3 id="notif-routes" className="text-sm font-semibold">
          Routes
        </h3>
        {settings.routes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No route is configured, so nothing is pushed.
          </p>
        ) : (
          <SettingsRows label="Routes">
            {settings.routes.map((r) => (
              <SettingsRow
                key={r.name}
                name={r.name}
                state={`Pushes to ${r.notifiers.length === 1 ? "1 notifier" : `${r.notifiers.length} notifiers`}.`}
                actions={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Details of route ${r.name}`}
                    onClick={() => setDetails({ kind: "route", name: r.name })}
                  >
                    Details
                  </Button>
                }
              />
            ))}
          </SettingsRows>
        )}
      </section>

      <section aria-labelledby="notif-senders" className="space-y-2">
        <h3 id="notif-senders" className="text-sm font-semibold">
          Senders
        </h3>
        {settings.senders.length === 0 ? (
          <p className="text-sm text-muted-foreground">No sender is configured.</p>
        ) : (
          <SettingsRows label="Senders">
            {settings.senders.map((x) => (
              <SettingsRow
                key={x.name}
                name={x.name}
                state={x.lastAlertAt ? `Last alert ${formatTime(x.lastAlertAt)}.` : "No alert yet."}
                actions={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Details of sender ${x.name}`}
                    onClick={() => setDetails({ kind: "sender", name: x.name })}
                  >
                    Details
                  </Button>
                }
              />
            ))}
          </SettingsRows>
        )}
      </section>

      <section aria-labelledby="notif-detectors" className="space-y-2">
        <h3 id="notif-detectors" className="text-sm font-semibold">
          Detectors
        </h3>
        {settings.detectors.length === 0 ? (
          <p className="text-sm text-muted-foreground">No detector is configured.</p>
        ) : (
          <SettingsRows label="Detectors">
            {settings.detectors.map((d) => (
              <SettingsRow
                key={d.name}
                name={d.name}
                state={d.reason}
                mark={d.state === "down" ? "fail" : null}
                markText="Down"
                actions={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Details of detector ${d.name}`}
                    onClick={() => setDetails({ kind: "detector", name: d.name })}
                  >
                    Details
                  </Button>
                }
              />
            ))}
          </SettingsRows>
        )}
      </section>

      <RowDialog
        open={details !== null}
        onClose={() => setDetails(null)}
        title={details ? `Details of ${details.kind} ${details.name}` : "Details"}
      >
        {details?.kind === "notifier" && notifier ? (
          <DetailList
            items={[
              [
                "Kind",
                <span key="k" className="mono">
                  {notifier.kind}
                </span>,
              ],
              ["Can do", capabilityText(notifier.capabilities)],
              [
                "Last delivery",
                notifier.lastDelivery ? (
                  <span key="l" className="inline-flex flex-wrap items-center gap-2">
                    <StatusBadge
                      family="Outcome"
                      state={OUTCOME_STATE[notifier.lastDelivery.outcome]}
                    />
                    {formatTime(notifier.lastDelivery.at)}
                  </span>
                ) : (
                  "nothing sent yet"
                ),
              ],
            ]}
          />
        ) : null}
        {details?.kind === "route" && route ? (
          <DetailList
            items={[
              ["Matches", matchText(route.match)],
              ["Notifiers", route.notifiers.join(", ")],
              ["Resolved", route.sendResolved ? "pushed" : "not pushed"],
              ["Repeat after", route.repeatAfter ?? settings.defaults.repeatAfter],
            ]}
          />
        ) : null}
        {details?.kind === "sender" && sender ? (
          <DetailList
            items={[
              [
                "Format",
                <span key="f" className="mono">
                  {sender.format}
                </span>,
              ],
              ["Last alert", sender.lastAlertAt ? formatTime(sender.lastAlertAt) : "none yet"],
            ]}
          />
        ) : null}
        {details?.kind === "detector" && detector ? (
          <>
            <DetailList
              items={[
                ["State", <StatusBadge key="s" family="Check" state={detector.state} />],
                [
                  "Kind",
                  <span key="k" className="mono">
                    {detector.kind}
                  </span>,
                ],
                ["Entity", entityLabel(detector.entity)],
                ["Declared", paramsText(detector)],
                ["Why", detector.reason],
                ...(detector.historySource
                  ? ([["History from", detector.historySource]] as Array<[string, React.ReactNode]>)
                  : []),
              ]}
            />
            {detector.kind === "learned" ? (
              <LearnedBaseline name={detector.name} entity={detector.entity} />
            ) : null}
          </>
        ) : null}
      </RowDialog>
    </div>
  );
}

/** Loads the settings and shows them; renders nothing when the feature is absent or unreadable. */
export function NotificationsSection({ csrf }: { csrf: string | null }) {
  const [settings, setSettings] = useState<NotificationSettingsView | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getNotificationSettings().then(
      (s) => {
        if (!cancelled) setSettings(s);
      },
      () => {
        if (!cancelled) {
          setSettings(null);
          setFailed(true);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);
  useReportSettingsSection(
    settings ? notificationsState(settings) : failed ? COULD_NOT_BE_READ : null,
  );
  if (settings === null) return null;
  return <NotificationsView settings={settings} csrf={csrf} />;
}
