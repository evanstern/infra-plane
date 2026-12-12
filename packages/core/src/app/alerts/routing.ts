// Routing (spec 059, research R5): which route a group takes, whether it is time to push, and the
// push itself. Pure. Routes are checked in file order and the first match wins; a route with an
// empty `match` is the default. A repeat push respects the Inbox: a group snoozed, or dismissed on
// the facts it has now, is not pushed again until it returns.
import type { AlertSeverity, NotificationReason } from "@infra-plane/contracts";
import { type Disposition, fingerprintOf } from "../../domain/inbox.js";
import type { Notification } from "../../ports/notifier.js";
import {
  type AlertDefaultsRuntime,
  type AlertGroupRecord,
  type AlertRecord,
  alertGroupItemId,
  type RouteRuntime,
  SEVERITY_RANK,
} from "./types.js";

/** Senders a group can be matched on: those of its alerts, and `detectors` for a detector group. */
export interface RouteSubject {
  readonly severity: AlertSeverity;
  readonly entity: string | null;
  readonly senders: readonly string[];
}

export const matchRoute = (
  routes: readonly RouteRuntime[],
  subject: RouteSubject,
): RouteRuntime | null => {
  for (const r of routes) {
    const m = r.match;
    if (m.severity !== undefined && !m.severity.includes(subject.severity)) continue;
    if (
      m.entityPrefix !== undefined &&
      !(subject.entity !== null && m.entityPrefix.some((p) => subject.entity?.startsWith(p)))
    ) {
      continue;
    }
    if (m.sender !== undefined && !subject.senders.some((s) => m.sender?.includes(s))) continue;
    return r;
  }
  return null;
};

/**
 * The facts an `alert.group` Inbox item rests on. The kind computes its fingerprint with this, so
 * a dismissal made on these facts holds until the group's severity changes or it is a new group.
 */
export const alertGroupFingerprint = (g: Pick<AlertGroupRecord, "id" | "severity">): string =>
  fingerprintOf(["alert.group", g.id, g.severity]);

/** True when the Inbox hides the group now: snoozed, or dismissed on its current facts. */
export const isSuppressed = (
  g: Pick<AlertGroupRecord, "id" | "severity">,
  d: Pick<Disposition, "kind" | "until" | "fingerprint"> | null | undefined,
  now: Date,
): boolean => {
  if (!d || d.kind === "cleared") return false;
  if (d.kind === "snooze") return d.until !== null && new Date(d.until).getTime() > now.getTime();
  return d.fingerprint === alertGroupFingerprint(g);
};

export interface DecideInput {
  readonly group: AlertGroupRecord;
  readonly route: RouteRuntime;
  readonly now: Date;
  readonly defaults: Pick<AlertDefaultsRuntime, "repeatAfterMs">;
  /** The Inbox hides the group (snoozed or dismissed). */
  readonly suppressed: boolean;
}

/**
 * Why to push now, or null. Open group: it opened and has not been pushed (`opened`); its
 * severity rose above what was pushed (`escalated`); `repeatAfter` has passed since the last push
 * and the Inbox is not hiding it (`repeat`). Closed group: the route sends resolved and the
 * resolved push has not been queued, and the group was pushed at all.
 */
export const decideNotification = (i: DecideInput): NotificationReason | null => {
  const { group: g, route, now } = i;
  if (g.state === "closed") {
    return route.sendResolved && g.lastNotifiedAt !== null && !g.resolvedNotifiedAt
      ? "resolved"
      : null;
  }
  if (g.lastNotifiedAt === null) return "opened";
  if (
    g.notifiedSeverity !== null &&
    SEVERITY_RANK[g.severity] > SEVERITY_RANK[g.notifiedSeverity]
  ) {
    return "escalated";
  }
  const every = route.repeatAfterMs ?? i.defaults.repeatAfterMs;
  if (!i.suppressed && now.getTime() - new Date(g.lastNotifiedAt).getTime() >= every) {
    return "repeat";
  }
  return null;
};

export interface BuildNotificationInput {
  readonly group: AlertGroupRecord;
  readonly alerts: readonly Pick<AlertRecord, "sender" | "name" | "count" | "summary" | "status">[];
  readonly checks: readonly { readonly name: string; readonly state: string }[];
  /** Origin of infra-plane, no trailing slash; empty: the link is a path. */
  readonly linkBase: string;
  readonly reason: NotificationReason;
}

const MAX_LINES = 6;
const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);

/** The neutral push for a group (title, markdown body, link, link buttons). */
export const buildNotification = (i: BuildNotificationInput): Notification => {
  const { group: g, alerts, checks } = i;
  const resolved = i.reason === "resolved";
  const total = alerts.length + checks.length;
  const first = alerts[0];
  const where = g.entity ?? "an entity that is not known";
  const headline =
    total === 1 && first
      ? first.name
      : total === 1 && checks[0]
        ? `Check ${checks[0].name}`
        : `${total} alerts on ${where}`;
  const title = clip(resolved ? `Resolved: ${headline}` : headline, 120);
  const lines = [
    ...alerts.map(
      (a) => `- ${a.name} (${a.sender}) x${a.count}${a.summary ? `: ${clip(a.summary, 120)}` : ""}`,
    ),
    ...checks.map((c) => `- check ${c.name} is ${c.state}`),
  ];
  const shown = lines.slice(0, MAX_LINES);
  if (lines.length > shown.length) shown.push(`- and ${lines.length - shown.length} more`);
  const body = [
    `${resolved ? "Resolved" : `Severity ${g.severity}`} on ${where}.`,
    "",
    ...shown,
  ].join("\n");
  const url = `${i.linkBase}/inbox/${encodeURIComponent(alertGroupItemId(g.id))}`;
  return {
    title,
    body,
    severity: g.severity,
    url,
    resolved,
    actions: resolved
      ? [{ label: "Open", url }]
      : [
          { label: "Open", url },
          { label: "Snooze 1 h", url: `${url}?snooze=1h` },
        ],
    groupId: g.id,
  };
};
