// retrospective.weekly and retrospective.stopped (spec 177 D3, D6). One item per run that still
// has an open proposal, listing them with the audit rows each rests on; accepting and dismissing
// happen on the retrospective page, where a tainted proposal must be opened first. A run that
// stopped on a broken audit chain says so, until a later run reads cleanly.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { RetroProposal, RetroRunRecord } from "../../retrospective/record.js";
import type { InboxKind } from "../types.js";

const PAGE = 100;
const MAX_PAGES = 20;

const asDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

const loadRuns = async (
  store: NonNullable<Parameters<InboxKind["collect"]>[0]["store"]>,
): Promise<RetroRunRecord[]> => {
  const out: RetroRunRecord[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const res = await store.query<RetroRunRecord>(
      "retro-run",
      {},
      { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
    );
    out.push(...res.items);
    if (res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  return out.sort((a, b) => asDate(b.createdAt).getTime() - asDate(a.createdAt).getTime());
};

/** The audit page's link to a row; each proposal's evidence is a list of these. */
export const auditRowHref = (seq: number): string => `/audit?seq=${seq}`;

const seqsOf = (p: RetroProposal): string =>
  p.evidence.map((e) => `#${e.seq} ${e.hash.slice(0, 8)}`).join(", ");

export const retrospectiveHref = (runId: string): string =>
  `/retrospective/${encodeURIComponent(runId)}`;

export const retrospectiveWeekly: InboxKind = {
  id: "retrospective.weekly",
  group: "when-you-can",
  collect: async ({ store, memory }) => {
    if (!store) return [];
    const items: InboxItem[] = [];
    // A memory-note proposal is open while its note is pending (spec 185 D3): the note decides.
    const pending = memory ? new Set(memory.pending.map((n) => n.id)) : null;
    const isOpen = (p: RetroProposal): boolean =>
      p.action.kind === "memory-note" && pending !== null && p.resultId !== null
        ? pending.has(p.resultId)
        : p.state === "open";
    for (const run of await loadRuns(store)) {
      if (run.state !== "complete") continue;
      const open = run.proposals.filter(isOpen);
      if (open.length === 0) continue;
      const at = asDate(run.createdAt);
      const href = retrospectiveHref(run.id);
      const review = open.filter((p) => p.tainted).length;
      items.push({
        id: `retrospective.weekly:${run.id}`,
        kind: "retrospective.weekly",
        group: "when-you-can",
        pill: { family: "Retrospective", state: review > 0 ? "needs-review" : "proposed" },
        title: `Weekly retrospective: ${open.length} ${open.length === 1 ? "proposal" : "proposals"}`,
        entity: { kind: "retrospective", id: run.id, name: "Weekly retrospective", href },
        since: at,
        sinceWord: "proposed",
        deadline: null,
        rankReason:
          "When you can: patterns from last week's audit log, proposed. Nothing is accepted until you do.",
        fingerprint: fingerprintOf([run.id, open.map((p) => [p.id, p.state, p.tainted])]),
        action: { label: "Review proposals", href },
        secondary: null,
        evidence: open.map((p) => ({
          fact: `${p.tainted ? "Needs your review: " : ""}${p.title} (audit rows ${seqsOf(p)})`,
          source: `retrospective: ${p.minerId}`,
          at,
          stale: false,
        })),
        report: { label: "Audit", href: "/audit" },
        note: null,
      });
    }
    return items;
  },
};

export const retrospectiveStopped: InboxKind = {
  id: "retrospective.stopped",
  group: "cannot-wait",
  collect: async ({ store }) => {
    if (!store) return [];
    const runs = await loadRuns(store);
    const newest = runs[0];
    if (!newest || newest.state !== "stopped") return [];
    const at = asDate(newest.createdAt);
    return [
      {
        id: `retrospective.stopped:${newest.id}`,
        kind: "retrospective.stopped",
        group: "cannot-wait",
        pill: { family: "Retrospective", state: "stopped" },
        title: "Weekly retrospective stopped: the audit chain did not verify",
        entity: {
          kind: "retrospective",
          id: newest.id,
          name: "Weekly retrospective",
          href: "/audit",
        },
        since: at,
        sinceWord: "stopped",
        deadline: null,
        rankReason:
          "Cannot wait: the audit log failed its integrity check, so the retrospective read nothing from it.",
        fingerprint: fingerprintOf([newest.id, newest.reason]),
        action: { label: "Open the audit log", href: "/audit" },
        secondary: null,
        evidence: [
          {
            fact: newest.reason ?? "The audit chain did not verify.",
            source: "audit",
            at,
            stale: false,
          },
        ],
        report: { label: "Audit", href: "/audit" },
        note: null,
      },
    ];
  },
};
