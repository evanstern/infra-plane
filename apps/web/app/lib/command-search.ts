// The command bar's search (spec 035 D1, D3, D4, D5). Pure: no React, no fetching.
//
// A target matches when every word of the query is a prefix of a word in its name or kind. Ranking:
// the scope entity's own targets first (D5), then exact name, then name prefix, then word prefix;
// ties keep source order. At most `GROUP_CAP` results per group. An empty query lists recent
// conversations, the pages and Run. The Ask row shows when the text matches nothing or ends in "?".
import type { RunItem } from "~/lib/commands";

export const GROUP_CAP = 8;
export const RECENT_CONVERSATIONS = 5;

export type GoToGroup = "entities" | "pages" | "reports" | "conversations";

/** Something Go to can open. */
export interface GoTarget {
  id: string;
  group: GoToGroup;
  /** "Node", "VM", "VM tab", "Page", "Report", "Conversation": matched and shown. */
  kind: string;
  name: string;
  /** The muted second line: an address, a count. */
  detail?: string;
  to: string;
  /** Belongs to the scope entity (its tabs): ranks first. */
  inScope?: boolean;
  /**
   * The label of a tab of an entity that is not in scope. It matches only when the query has two
   * or more words and one of them starts a word of the label, so "demo-web backups" finds it and
   * "demo-w" does not list every tab of every VM.
   */
  tabLabel?: string;
  /** Extra words that find the target without being shown: "cron" finds Schedules. */
  keywords?: readonly string[];
}

export interface Sources {
  entities: readonly GoTarget[];
  pages: readonly GoTarget[];
  reports: readonly GoTarget[];
  /** Newest first. */
  conversations: readonly GoTarget[];
  run: readonly RunItem[];
}

export interface AskRow {
  text: string;
}

export interface SearchResult {
  /** Entities, pages, conversations: the "Go to" group. */
  goTo: GoTarget[];
  /** The Reports heading under Go to. */
  reports: GoTarget[];
  run: RunItem[];
  ask: AskRow | null;
}

const WORD = /[\p{L}\p{N}]+/gu;

export function words(text: string): string[] {
  return text.toLowerCase().match(WORD) ?? [];
}

function allPrefixes(query: readonly string[], haystack: readonly string[]): boolean {
  return query.every((q) => haystack.some((w) => w.startsWith(q)));
}

/** 0 exact name, 1 name prefix, 2 word prefix, null no match. */
function rank(
  queryText: string,
  query: readonly string[],
  name: string,
  kind: string,
  keywords: readonly string[],
): number | null {
  if (!allPrefixes(query, [...words(name), ...words(kind), ...keywords.flatMap(words)]))
    return null;
  const lower = name.toLowerCase();
  if (lower === queryText) return 0;
  if (lower.startsWith(queryText)) return 1;
  return 2;
}

function pick<T>(
  items: readonly T[],
  queryText: string,
  query: readonly string[],
  info: (item: T) => {
    name: string;
    kind: string;
    inScope: boolean;
    tabLabel: string | null;
    keywords: readonly string[];
  },
): T[] {
  const scored: { item: T; scope: number; rank: number; order: number }[] = [];
  items.forEach((item, order) => {
    const i = info(item);
    if (i.tabLabel !== null) {
      const label = words(i.tabLabel);
      if (query.length < 2 || !query.some((q) => label.some((w) => w.startsWith(q)))) return;
    }
    const r = rank(queryText, query, i.name, i.kind, i.keywords);
    if (r === null) return;
    scored.push({ item, scope: i.inScope ? 0 : 1, rank: r, order });
  });
  scored.sort((a, b) => a.scope - b.scope || a.rank - b.rank || a.order - b.order);
  return scored.slice(0, GROUP_CAP).map((s) => s.item);
}

const goInfo = (t: GoTarget) => ({
  name: t.name,
  kind: t.kind,
  inScope: t.inScope === true,
  tabLabel: t.tabLabel ?? null,
  keywords: t.keywords ?? [],
});

const VERB = /^(?:jump\s+to|go\s+to|open|show)\s+/;
const VM_PREFIX = /^vm(?:[-\s]+|(?=\d))/;

/**
 * The VM id a query names (spec 095 D4): optionally a verb ("jump to", "go to", "open", "show"),
 * optionally a "vm-" or "vm " prefix, then digits. Null when the query is anything else.
 */
export function vmIdOfQuery(rawQuery: string): string | null {
  const q = rawQuery.trim().toLowerCase().replace(VERB, "").replace(VM_PREFIX, "").trim();
  return /^\d+$/.test(q) ? q : null;
}

export function search(rawQuery: string, sources: Sources, scoped: boolean): SearchResult {
  const text = rawQuery.trim().toLowerCase();
  const query = words(text);

  if (query.length === 0) {
    return {
      goTo: [...sources.conversations.slice(0, RECENT_CONVERSATIONS), ...sources.pages].slice(
        0,
        GROUP_CAP + RECENT_CONVERSATIONS,
      ),
      reports: [],
      run: scoped ? sources.run.slice(0, GROUP_CAP) : [],
      ask: null,
    };
  }

  const found = pick(
    [...sources.entities, ...sources.pages, ...sources.conversations],
    text,
    query,
    goInfo,
  );
  // The VM a query names by id comes first, matched on the id as well as the name.
  const vmId = vmIdOfQuery(text);
  const byId = vmId ? sources.entities.filter((t) => t.id === `vm:${vmId}`) : [];
  const goTo = [...byId, ...found.filter((t) => !byId.includes(t))].slice(0, GROUP_CAP);
  const reports = pick(sources.reports, text, query, goInfo);
  const run = scoped
    ? pick(sources.run, text, query, (r) => ({
        name: r.label,
        kind: "",
        inScope: true,
        tabLabel: null,
        keywords: [],
      }))
    : [];
  const matched = goTo.length + reports.length + run.length > 0;
  const ask = !matched || rawQuery.trim().endsWith("?") ? { text: rawQuery.trim() } : null;
  return { goTo, reports, run, ask };
}
