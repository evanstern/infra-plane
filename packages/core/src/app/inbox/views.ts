// Read models the HTTP API and the operations both serve for the Inbox: domain values with their
// times as ISO strings, typed against the contract views.
import type {
  ActiveDispositionView,
  HiddenItemView,
  InboxItemResponseView,
  InboxItemView,
  InboxListView,
  InboxQuietView,
} from "@infra-plane/contracts";
import type { ActiveDisposition, HiddenItem, InboxItem } from "../../domain/inbox.js";
import type { InboxItemDetail, InboxList, InboxQuiet } from "./service.js";

const iso = (d: Date): string => d.toISOString();
const isoOrNull = (d: Date | null): string | null => (d === null ? null : iso(d));

export const inboxItemJson = (i: InboxItem): InboxItemView => ({
  id: i.id,
  kind: i.kind,
  group: i.group,
  pill: { ...i.pill },
  title: i.title,
  entity: { ...i.entity },
  since: isoOrNull(i.since),
  sinceWord: i.sinceWord,
  deadline: isoOrNull(i.deadline),
  rankReason: i.rankReason,
  fingerprint: i.fingerprint,
  action: { ...i.action },
  secondary: i.secondary ? { ...i.secondary } : null,
  evidence: i.evidence.map((r) => ({
    fact: r.fact,
    source: r.source,
    at: iso(r.at),
    stale: r.stale,
    ...(r.kind ? { kind: r.kind } : {}),
  })),
  report: { ...i.report },
  note: i.note,
  ...(i.body ? { body: i.body } : {}),
});

const dispositionJson = (d: ActiveDisposition): ActiveDispositionView => ({
  kind: d.kind,
  reason: d.reason,
  until: isoOrNull(d.until),
  at: iso(d.at),
  actor: { ...d.actor },
});

const hiddenJson = (h: HiddenItem): HiddenItemView => ({
  item: inboxItemJson(h.item),
  disposition: dispositionJson(h.disposition),
});

/** GET /api/inbox and `inbox_list`. */
export const inboxListJson = (l: InboxList): InboxListView => ({
  groups: l.groups.map((g) => ({ group: g.group, items: g.items.map(inboxItemJson) })),
  counts: { ...l.counts },
  hidden: {
    snoozed: l.hidden.snoozed.map(hiddenJson),
    dismissed: l.hidden.dismissed.map(hiddenJson),
    dismissedThisWeek: l.hidden.dismissedThisWeek,
  },
});

/** GET /api/inbox/:item, the write answers, and `inbox_item`. */
export const inboxItemDetailJson = (d: InboxItemDetail): InboxItemResponseView => ({
  item: inboxItemJson(d.item),
  disposition: d.disposition ? dispositionJson(d.disposition) : null,
});

/** GET /api/inbox/quiet. */
export const inboxQuietJson = (q: InboxQuiet): InboxQuietView => ({
  lines: q.lines.map((l) => ({ pill: { ...l.pill }, count: l.count, text: l.text, href: l.href })),
  sources: q.sources.map((s) => ({
    name: s.name,
    kind: s.kind,
    reads: s.reads,
    label: s.label,
    check: s.check,
    lastReadAt: isoOrNull(s.lastReadAt),
    reason: s.reason,
  })),
  reporting: { ...q.reporting },
  rule: q.rule,
});
