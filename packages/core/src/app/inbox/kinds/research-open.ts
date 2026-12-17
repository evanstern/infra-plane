// research.open (spec 072 D5): a question the operator could not get an answer to and asked to
// track. When you can: nothing is failing. The action opens the conversation it came from; the
// item stays until the operator dismisses it. Items come from `research-item` records.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { ResearchItemRecord } from "../../../domain/research.js";
import type { InboxKind } from "../types.js";

const TITLE_MAX = 80;
const PAGE = 100;
const MAX_PAGES = 10;

const short = (text: string): string => {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > TITLE_MAX ? `${one.slice(0, TITLE_MAX - 1)}…` : one;
};

export const researchOpen: InboxKind = {
  id: "research.open",
  group: "when-you-can",
  collect: async ({ store }) => {
    if (!store) return [];
    const records: ResearchItemRecord[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<ResearchItemRecord>(
        "research-item",
        { where: { state: "open" } },
        { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
      );
      records.push(...res.items);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return records.map((r): InboxItem => {
      const at = r.createdAt instanceof Date ? r.createdAt : new Date(r.createdAt);
      const href = `/ask/${encodeURIComponent(r.conversationId)}`;
      return {
        id: `research.open:${r.id}`,
        kind: "research.open",
        group: "when-you-can",
        pill: { family: "Research", state: "open" },
        title: `Research: ${short(r.question)}`,
        entity: { kind: "conversation", id: r.conversationId, name: short(r.question), href },
        since: at,
        sinceWord: "open",
        deadline: null,
        rankReason: "When you can: a question with no source is waiting to be researched.",
        fingerprint: fingerprintOf([r.id, r.state]),
        action: { label: "Open the conversation", href },
        secondary: null,
        evidence: [
          ...(r.questions && r.questions.length > 1
            ? r.questions.map((q) => ({
                fact: `Asked: ${q}`,
                source: "ask",
                at,
                stale: false,
              }))
            : [{ fact: `Asked: ${r.question}`, source: "ask", at, stale: false }]),
          {
            fact:
              r.sourcesSearched.length > 0
                ? `Sources searched: ${r.sourcesSearched.join(", ")}`
                : "No source was searched",
            source: "ask",
            at,
            stale: false,
          },
          { fact: `Abstained: ${r.abstainReason}`, source: "ask", at, stale: false },
        ],
        report: { label: "Ask", href: "/ask" },
        note: null,
      };
    });
  },
};
