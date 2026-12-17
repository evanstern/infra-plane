// memory.proposed and memory.expiring (spec 179 D5, D6). One memory.proposed item per pending note,
// "When you can": the note's title, who proposed it, whether the guard or a tainted turn marked it,
// and the audit rows it cites. Accept and Drop sit on the item's page and on /memory; a tainted
// note is accepted only after Open shows the full note, a blocked one only dropped. One
// memory.expiring item lists the accepted notes that expire within 14 days. Neither item carries a
// note body: the page that decides reads it.
import {
  MEMORY_EXPIRING_DAYS,
  type MemoryNote,
  type MemoryReview,
  memoryNoteHref,
  memoryReviewOf,
} from "@infra-plane/contracts";
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { InboxKind } from "../types.js";

const MEMORY_PAGE_HREF = "/memory";
const day = (iso: string | null): string => (iso === null ? "no expiry" : iso.slice(0, 10));

const pillOf = (review: MemoryReview): string =>
  review === "blocked" ? "blocked" : review === "needs-review" ? "needs-review" : "proposed";

const reviewWords = (review: MemoryReview): string =>
  review === "blocked"
    ? "The guard held it back: it can only be dropped."
    : review === "needs-review"
      ? "Needs your review: open it and read the full note before you accept it."
      : "Nothing was flagged. Accept shows you the exact note first.";

export const memoryProposed: InboxKind = {
  id: "memory.proposed",
  group: "when-you-can",
  collect: ({ memory }) => {
    if (!memory) return [];
    return memory.pending.map((n): InboxItem => {
      const review = memoryReviewOf(n);
      const at = new Date(n.createdAt);
      const href = memoryNoteHref(n.id);
      const p = n.provenance;
      return {
        id: `memory.proposed:${n.id}`,
        kind: "memory.proposed",
        group: "when-you-can",
        pill: { family: "Memory", state: pillOf(review) },
        title: `${review === "clean" ? "Memory note" : "Memory note to review"}: ${n.title}`,
        entity: { kind: "memory", id: n.id, name: n.title, href },
        since: at,
        sinceWord: "proposed",
        deadline: null,
        rankReason:
          "When you can: a note was proposed for memory. Nothing is remembered until you accept it.",
        fingerprint: fingerprintOf([n.id, n.version, review]),
        action: { label: "Open", href },
        secondary: null,
        evidence: [
          {
            fact: `Proposed by ${p.proposer.kind} ${p.proposer.id}. ${reviewWords(review)}`,
            source: "memory",
            at,
            stale: false,
          },
          ...p.verdicts.flatMap((v) =>
            v.reasons.map((r) => ({
              fact: `Guard ${v.decision}: ${r.code}`,
              source: `guard: ${v.adapter}`,
              at,
              stale: false,
            })),
          ),
          ...(p.auditSeqs.length > 0
            ? [
                {
                  fact: `Cites audit rows ${p.auditSeqs.map((a) => `#${a.seq}`).join(", ")}`,
                  source: "audit",
                  at,
                  stale: false,
                },
              ]
            : []),
        ],
        report: { label: "Memory", href: MEMORY_PAGE_HREF },
        note: null,
      };
    });
  },
};

const expiringTitle = (n: number): string =>
  `${n} memory ${n === 1 ? "note expires" : "notes expire"} within ${MEMORY_EXPIRING_DAYS} days`;

export const memoryExpiring: InboxKind = {
  id: "memory.expiring",
  group: "this-week",
  collect: ({ memory, now }) => {
    if (!memory || memory.expiring.length === 0) return [];
    const notes: readonly MemoryNote[] = memory.expiring;
    const first = notes[0] as MemoryNote;
    return [
      {
        id: "memory.expiring:notes",
        kind: "memory.expiring",
        group: "this-week",
        pill: { family: "Memory", state: "expiring" },
        title: expiringTitle(notes.length),
        entity: { kind: "memory", id: "expiring", name: "Memory", href: MEMORY_PAGE_HREF },
        since: now,
        sinceWord: "listed",
        deadline: first.expiresAt === null ? null : new Date(first.expiresAt),
        rankReason:
          "This week: accepted notes stop being read back when they expire. Renew the ones you still want.",
        fingerprint: fingerprintOf(notes.map((n) => [n.id, n.version, n.expiresAt])),
        action: { label: "Open memory", href: MEMORY_PAGE_HREF },
        secondary: null,
        evidence: notes.map((n) => ({
          fact: `${n.title} expires ${day(n.expiresAt)}`,
          source: "memory",
          at: new Date(n.acceptedAt ?? n.createdAt),
          stale: false,
        })),
        report: { label: "Memory", href: MEMORY_PAGE_HREF },
        note: null,
      },
    ];
  },
};
