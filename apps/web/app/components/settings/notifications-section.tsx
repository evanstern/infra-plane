// Settings → Notifications (spec 059): the notifiers with what each can do and its last delivery
// (and a "Send a test" button), the routes, the senders and the detectors, as the server reports
// them. Nothing here is a secret: the view carries names, kinds and times only. The section is
// hidden when the deployment has no alerts.
import type { DetectorView, NotificationSettingsView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatTime } from "@infra-plane/ui/lib/format";
import { Fragment, useEffect, useState } from "react";
import { LearnedBaseline } from "~/components/learned-baseline";
import { getNotificationSettings, sendTestNotification } from "~/lib/api";
import { entityLabel } from "~/lib/health";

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
    <Card data-testid="notifications">
      <CardHeader>
        <CardTitle>
          <h2>Notifications</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <section aria-labelledby="notif-notifiers" className="space-y-2">
          <h3 id="notif-notifiers" className="text-sm font-semibold">
            Notifiers
          </h3>
          {settings.notifiers.length === 0 ? (
            <p className="text-sm text-muted-foreground">No notifier is configured.</p>
          ) : (
            <div className="relative overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead>Can do</TableHead>
                    <TableHead>Last delivery</TableHead>
                    <TableHead>
                      <span className="sr-only">Test</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {settings.notifiers.map((n) => (
                    <TableRow key={n.name}>
                      <TableCell className="font-medium">{n.name}</TableCell>
                      <TableCell className="mono">{n.kind}</TableCell>
                      <TableCell>{capabilityText(n.capabilities)}</TableCell>
                      <TableCell>
                        {n.lastDelivery ? (
                          <span className="inline-flex flex-wrap items-center gap-2">
                            <StatusBadge
                              family="Outcome"
                              state={OUTCOME_STATE[n.lastDelivery.outcome]}
                            />
                            {formatTime(n.lastDelivery.at)}
                          </span>
                        ) : (
                          "nothing sent yet"
                        )}
                      </TableCell>
                      <TableCell>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy !== null}
                          aria-label={`Send a test through ${n.name}`}
                          onClick={() => void test(n.name)}
                        >
                          Send a test
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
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
            <div className="relative overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Matches</TableHead>
                    <TableHead>Notifiers</TableHead>
                    <TableHead>Resolved</TableHead>
                    <TableHead>Repeat after</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {settings.routes.map((r) => (
                    <TableRow key={r.name}>
                      <TableCell className="font-medium">{r.name}</TableCell>
                      <TableCell>{matchText(r.match)}</TableCell>
                      <TableCell>{r.notifiers.join(", ")}</TableCell>
                      <TableCell>{r.sendResolved ? "pushed" : "not pushed"}</TableCell>
                      <TableCell>{r.repeatAfter ?? settings.defaults.repeatAfter}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>

        <section aria-labelledby="notif-senders" className="space-y-2">
          <h3 id="notif-senders" className="text-sm font-semibold">
            Senders
          </h3>
          {settings.senders.length === 0 ? (
            <p className="text-sm text-muted-foreground">No sender is configured.</p>
          ) : (
            <div className="relative overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Format</TableHead>
                    <TableHead>Last alert</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {settings.senders.map((s) => (
                    <TableRow key={s.name}>
                      <TableCell className="font-medium">{s.name}</TableCell>
                      <TableCell className="mono">{s.format}</TableCell>
                      <TableCell>
                        {s.lastAlertAt ? formatTime(s.lastAlertAt) : "none yet"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>

        <section aria-labelledby="notif-detectors" className="space-y-2">
          <h3 id="notif-detectors" className="text-sm font-semibold">
            Detectors
          </h3>
          {settings.detectors.length === 0 ? (
            <p className="text-sm text-muted-foreground">No detector is configured.</p>
          ) : (
            <div className="relative overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>State</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead>Entity</TableHead>
                    <TableHead>Declared</TableHead>
                    <TableHead>Why</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {settings.detectors.map((d) => (
                    <Fragment key={d.name}>
                      <TableRow>
                        <TableCell>
                          <StatusBadge family="Check" state={d.state} />
                        </TableCell>
                        <TableCell className="font-medium">{d.name}</TableCell>
                        <TableCell className="mono">{d.kind}</TableCell>
                        <TableCell>{entityLabel(d.entity)}</TableCell>
                        <TableCell>{paramsText(d)}</TableCell>
                        <TableCell>
                          {d.reason}
                          {d.historySource ? (
                            <span className="block text-xs text-muted-foreground">
                              History from {d.historySource}
                            </span>
                          ) : null}
                        </TableCell>
                      </TableRow>
                      {d.kind === "learned" ? (
                        <TableRow>
                          <TableCell colSpan={6}>
                            <LearnedBaseline name={d.name} entity={d.entity} />
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      </CardContent>
    </Card>
  );
}

/** Loads the settings and shows them; renders nothing when the feature is absent or unreadable. */
export function NotificationsSection({ csrf }: { csrf: string | null }) {
  const [settings, setSettings] = useState<NotificationSettingsView | null>(null);
  useEffect(() => {
    let cancelled = false;
    getNotificationSettings().then(
      (s) => {
        if (!cancelled) setSettings(s);
      },
      () => {
        if (!cancelled) setSettings(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);
  if (settings === null) return null;
  return <NotificationsView settings={settings} csrf={csrf} />;
}
