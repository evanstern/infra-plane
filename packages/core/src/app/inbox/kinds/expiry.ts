// Expiry kinds (spec 065 D8, SPEC 6.2): expiry.upcoming (inside the notice window, outside the
// soon window: When you can), expiry.expiring (inside the soon window: This week), expiry.expired
// (passed: Cannot wait) and tunnel.down (Cannot wait). One item per subject; its kind moves as time
// passes. No item has a write action (Q-B): the next action opens the entity's Health tab, or the
// Expiry report when the subject is not placed on an entity.
import type { ExpiryItemView, ExpiryTunnelView } from "@infra-plane/contracts";
import {
  type EvidenceRow,
  fingerprintOf,
  type InboxEntity,
  type InboxGroup,
  type InboxItem,
  type InboxLink,
} from "../../../domain/inbox.js";
import type { CollectContext, InboxKind } from "../types.js";
import { pageOf } from "./check-common.js";

export const EXPIRY_REPORT: InboxLink = { label: "Expiry report", href: "/estate/reports/expiry" };

const KIND_WORD = { certificate: "Certificate", domain: "Domain", "vpn-key": "VPN key" } as const;

interface Place {
  readonly entity: InboxEntity;
  readonly action: InboxLink;
}

const placeOf = (key: string | null, id: string, name: string, ctx: CollectContext): Place => {
  const page = pageOf(key, ctx);
  if (page) {
    return {
      entity: { kind: page.kind, id: page.id, name: page.name, href: page.href },
      action: { label: "Open the Health tab", href: `${page.href}/health` },
    };
  }
  if (key?.startsWith("service:")) {
    const svc = key.slice("service:".length);
    const href = `/estate/services/${encodeURIComponent(svc)}`;
    return {
      entity: { kind: "service", id: svc, name: svc, href },
      action: { label: "Open the Health tab", href: `${href}/health` },
    };
  }
  return {
    entity: { kind: "expiry", id, name, href: EXPIRY_REPORT.href },
    action: { label: "Open the Expiry report", href: EXPIRY_REPORT.href },
  };
};

/** The Expiry report's arrival link that plans a renewal once (spec 111). */
export const renewLink = (itemId: string): InboxLink => ({
  label: "Renew",
  href: `${EXPIRY_REPORT.href}?plan=cert.renew&item=${encodeURIComponent(itemId)}`,
});

const dayWord = (n: number): string => `${Math.abs(n)} day${Math.abs(n) === 1 ? "" : "s"}`;

const itemOf = (
  i: ExpiryItemView,
  kind: "expiry.upcoming" | "expiry.expiring" | "expiry.expired",
  group: InboxGroup,
  ctx: CollectContext,
): InboxItem => {
  const place = placeOf(i.entity, i.id, i.subject, ctx);
  const renewable = i.renewable === true && i.kind === "certificate" && kind !== "expiry.upcoming";
  const word = KIND_WORD[i.kind];
  const expired = kind === "expiry.expired";
  const when = expired
    ? `expired ${dayWord(i.daysLeft)} ago`
    : i.daysLeft < 1
      ? "expires within a day"
      : `expires in ${dayWord(i.daysLeft)}`;
  const row = (fact: string): EvidenceRow => ({
    fact,
    source: `expiry: ${i.source}`,
    at: new Date(i.readAt),
    stale: i.stale,
  });
  return {
    id: `${kind}:${i.id}`,
    kind,
    group,
    pill: { family: "Expiry", state: i.state },
    title: `${word} ${i.subject} ${when}`,
    entity: place.entity,
    since: null,
    sinceWord: expired ? "expired" : "left",
    deadline: new Date(i.notAfter),
    rankReason: expired
      ? `Cannot wait: the ${word.toLowerCase()} for ${i.subject} has expired.`
      : group === "this-week"
        ? `This week: the ${word.toLowerCase()} for ${i.subject} ${when}.`
        : `When you can: the ${word.toLowerCase()} for ${i.subject} ${when}.`,
    // The fingerprint holds `notAfter`: a renewal changes it, so a dismissal does not outlive one.
    fingerprint: fingerprintOf([kind, i.id, i.notAfter]),
    // A certificate a renewal entry covers offers "Renew" first (spec 111); the page it opens plans
    // a `cert.renew`, and nothing runs until an operator approves that plan.
    action: renewable ? renewLink(i.id) : place.action,
    secondary: renewable ? place.action : null,
    evidence: [
      row(`Not valid after: ${i.notAfter}`),
      row(`Detail: ${i.detail}`),
      row(
        `Read at ${i.readAt}${i.stale ? ` (stale: the last read failed, ${i.error ?? "unreachable"})` : ""}`,
      ),
    ],
    report: EXPIRY_REPORT,
    note: renewable
      ? "Renew plans the declared renew command for an operator to approve."
      : "infra-plane warns only; renew it where it is issued.",
  };
};

const expiryKind = (
  id: "expiry.upcoming" | "expiry.expiring" | "expiry.expired",
  group: InboxGroup,
  pick: (i: ExpiryItemView, soonDays: number) => boolean,
): InboxKind => ({
  id,
  group,
  collect: (ctx) =>
    (ctx.expiry?.items ?? [])
      .filter((i) => pick(i, ctx.expiry?.windows[i.kind].soonDays ?? 7))
      .map((i) => itemOf(i, id, group, ctx)),
});

export const expiryUpcoming = expiryKind(
  "expiry.upcoming",
  "when-you-can",
  (i, soon) => i.state === "expiring" && i.daysLeft >= soon,
);
export const expiryExpiring = expiryKind(
  "expiry.expiring",
  "this-week",
  (i, soon) => i.state === "expiring" && i.daysLeft < soon,
);
export const expiryExpired = expiryKind(
  "expiry.expired",
  "cannot-wait",
  (i) => i.state === "expired",
);

const tunnelItem = (t: ExpiryTunnelView, ctx: CollectContext): InboxItem => {
  const place = placeOf(t.entity, t.id, t.subject, ctx);
  const row = (fact: string): EvidenceRow => ({
    fact,
    source: `expiry: ${t.source}`,
    at: new Date(t.readAt),
    stale: t.stale,
  });
  return {
    id: `tunnel.down:${t.id}`,
    kind: "tunnel.down",
    group: "cannot-wait",
    pill: { family: "Check", state: "down" },
    title: `Tunnel ${t.subject} is down`,
    entity: place.entity,
    since: t.lastSeen ? new Date(t.lastSeen) : null,
    sinceWord: "last seen",
    deadline: null,
    rankReason: `Cannot wait: ${t.subject} has not been seen for more than ${ctx.expiry?.tunnelDownAfterMinutes ?? 30} minutes.`,
    fingerprint: fingerprintOf(["tunnel.down", t.id, t.lastSeen]),
    action: place.action,
    secondary: null,
    evidence: [row(`Last seen: ${t.lastSeen ?? "never"}`), row(`Read at ${t.readAt}`)],
    report: EXPIRY_REPORT,
    note: null,
  };
};

export const tunnelDown: InboxKind = {
  id: "tunnel.down",
  group: "cannot-wait",
  collect: (ctx) =>
    (ctx.expiry?.tunnels ?? []).filter((t) => t.state === "down").map((t) => tunnelItem(t, ctx)),
};
