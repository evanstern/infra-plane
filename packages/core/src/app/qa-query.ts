// The Q&A query path (specs/007-cited-qa/research.md R4, R5, R10; FR-014 to FR-018).
//
// Every source is queried on every turn, in parallel, each under its own deadline. A source that
// misses its deadline is abandoned and named in `timedOut`; a source that throws is named in
// `failed`. The ranked lists are fused with RRF, the top hits are fetched in parallel, and each
// item is split into chunks. Indexed ("document") items are cached in process memory for ten
// minutes; live items are never cached.
import { chunkItem } from "../domain/chunk.js";
import { type FusedHit, fuseRankings } from "../domain/rrf.js";
import type {
  ContextSourcePort,
  SourceHit,
  SourceItem,
  SourceRef,
} from "../ports/context-source.js";

export const TOP_FETCH = 8;
export const FETCH_CACHE_TTL_MS = 10 * 60_000;

/** One chunk of fetched content, before it gets a handle. */
export interface QueryChunk {
  readonly source: string;
  readonly itemId: string;
  readonly title: string;
  readonly ref: SourceRef;
  /** ISO time. */
  readonly updatedAt: string;
  readonly kind: "document" | "live";
  readonly text: string;
}

export interface QueryOutcome {
  /** Every source asked, in configuration order. */
  readonly routed: readonly string[];
  readonly timedOut: readonly string[];
  readonly failed: readonly string[];
  /** Hits returned across every source, before fusion. */
  readonly hitCount: number;
  /** Chunks of the fetched top hits, in fused order then document order. */
  readonly chunks: readonly QueryChunk[];
}

export interface FetchCache {
  get(source: string, id: string): SourceItem | null;
  set(source: string, id: string, item: SourceItem): void;
}

export const createFetchCache = (
  clock: () => Date,
  ttlMs: number = FETCH_CACHE_TTL_MS,
): FetchCache => {
  const map = new Map<string, { item: SourceItem; at: number }>();
  const key = (source: string, id: string) => `${source}\u0000${id}`;
  return {
    get(source, id) {
      const hit = map.get(key(source, id));
      if (!hit) return null;
      if (clock().getTime() - hit.at >= ttlMs) {
        map.delete(key(source, id));
        return null;
      }
      return hit.item;
    },
    set(source, id, item) {
      map.set(key(source, id), { item, at: clock().getTime() });
    },
  };
};

export interface QueryOptions {
  readonly sources: readonly ContextSourcePort[];
  /** Per-source deadline for search, and again for fetch, in ms. */
  readonly deadlineMs: number;
  readonly clock: () => Date;
  readonly cache: FetchCache;
  /** Names the estate knows, already resolved (spec 091). Absent: one search per source. */
  readonly entityNames?: readonly string[];
}

/** Most entity names searched for one question (spec 091 D1). */
export const MAX_ENTITY_NAMES = 3;
export const MIN_ENTITY_NAME_LENGTH = 3;

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The known names that appear in the question: case-insensitive, whole word (a name never matches
 * inside a longer word), longest first so `web-1` does not also count `web`, at most
 * MAX_ENTITY_NAMES, names under MIN_ENTITY_NAME_LENGTH ignored. Names match literally. A name
 * listed twice (ignoring case) counts once. Returned as listed.
 */
export const matchEntityNames = (question: string, names: readonly string[]): string[] => {
  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    const key = name.toLowerCase();
    if (name.length < MIN_ENTITY_NAME_LENGTH || seen.has(key)) continue;
    seen.add(key);
    candidates.push(name);
  }
  candidates.sort((a, b) => b.length - a.length);
  const found: string[] = [];
  // Text left after removing the names already matched, so `web` does not match inside `web-1`.
  let rest = question;
  for (const name of candidates) {
    if (found.length >= MAX_ENTITY_NAMES) break;
    const re = new RegExp(`(?<![\\p{L}\\p{N}_-])${escapeRegExp(name)}(?![\\p{L}\\p{N}_-])`, "giu");
    if (!re.test(rest)) continue;
    found.push(name);
    rest = rest.replace(re, " ");
  }
  return found;
};

export class DeadlineMissed extends Error {}

/** Rejects with DeadlineMissed `ms` from now; the slow call is abandoned, not cancelled. */
export const withDeadline = <T>(call: () => Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new DeadlineMissed()), ms);
    Promise.resolve()
      .then(call)
      .then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (e: unknown) => {
          clearTimeout(timer);
          reject(e);
        },
      );
  });

/** Records a source that missed its deadline or threw; a deadline outranks a failure. */
export interface MissTracker {
  readonly timedOut: Set<string>;
  readonly failed: Set<string>;
  miss(name: string, err: unknown): void;
}

export const createMissTracker = (): MissTracker => {
  const timedOut = new Set<string>();
  const failed = new Set<string>();
  return {
    timedOut,
    failed,
    miss(name, err) {
      if (err instanceof DeadlineMissed) {
        failed.delete(name);
        timedOut.add(name);
      } else if (!timedOut.has(name)) {
        failed.add(name);
      }
    },
  };
};

/**
 * The search half of a query: the question and each entity name it mentions are searched on every
 * source in parallel under the per-source deadline, and the rankings are fused. Shared by the
 * answer path (`runQuery`) and the knowledge tools (spec 120).
 */
export const searchAndFuse = async (
  opts: QueryOptions,
  question: string,
  tracker: MissTracker,
): Promise<{ hitCount: number; top: FusedHit[]; hits: Map<string, SourceHit> }> => {
  const { sources, deadlineMs, clock } = opts;
  const deadline = () => new Date(clock().getTime() + deadlineMs);

  // The question itself first, then each entity name it mentions (spec 091): one ranking each.
  const matched = matchEntityNames(question, opts.entityNames ?? []);
  const queries = [question, ...matched];
  const searched = (
    await Promise.all(
      sources.flatMap((source) =>
        queries.map(async (q): Promise<{ source: string; hits: readonly SourceHit[] }> => {
          try {
            const d = deadline();
            return {
              source: source.name,
              hits: await withDeadline(() => source.search(q, d), deadlineMs),
            };
          } catch (err) {
            tracker.miss(source.name, err);
            return { source: source.name, hits: [] };
          }
        }),
      ),
    )
  ).flat();
  const hitCount = searched.reduce((n, s) => n + s.hits.length, 0);
  // An entity search whose top hits the question search already ranks in its own top hits adds no
  // evidence: counting it again would double the score of hits already near the top (a source
  // that ignores the query, or a name that is also the question's main word).
  const asked = new Map<string, Set<string>>();
  searched.forEach((s, i) => {
    if (i % queries.length === 0) {
      asked.set(s.source, new Set(s.hits.slice(0, TOP_FETCH).map((h) => h.id)));
    }
  });
  const fresh = searched.filter(
    (s, i) =>
      i % queries.length === 0 ||
      s.hits.slice(0, TOP_FETCH).some((h) => !asked.get(s.source)?.has(h.id)),
  );
  // The first hit seen for an item, for its title and snippet.
  const hits = new Map<string, SourceHit>();
  for (const s of searched) {
    for (const h of s.hits) {
      const key = `${s.source}\u0000${h.id}`;
      if (!hits.has(key)) hits.set(key, h);
    }
  }
  return { hitCount, top: fuseRankings(fresh), hits };
};

/**
 * One item through its source's port, under the fetch deadline, with the document cache (live
 * items are never cached, R10). A source that misses or throws is recorded and the item is null.
 */
export const fetchSourceItem = async (
  opts: QueryOptions,
  source: ContextSourcePort,
  id: string,
  tracker: MissTracker,
): Promise<SourceItem | null> => {
  const { deadlineMs, clock, cache } = opts;
  const cacheable = source.capabilities().kind === "document";
  if (cacheable) {
    const cached = cache.get(source.name, id);
    if (cached) return cached;
  }
  try {
    const d = new Date(clock().getTime() + deadlineMs);
    const item = await withDeadline(() => source.fetch(id, d), deadlineMs);
    if (item && cacheable && item.kind === "document") cache.set(source.name, id, item);
    return item;
  } catch (err) {
    tracker.miss(source.name, err);
    return null;
  }
};

export const runQuery = async (opts: QueryOptions, question: string): Promise<QueryOutcome> => {
  const { sources } = opts;
  const tracker = createMissTracker();
  const { hitCount, top: fused } = await searchAndFuse(opts, question, tracker);
  const top = fused.slice(0, TOP_FETCH);
  const byName = new Map(sources.map((s) => [s.name, s]));

  const items = await Promise.all(
    top.map(async (hit): Promise<SourceItem | null> => {
      const source = byName.get(hit.source);
      if (!source) return null;
      return fetchSourceItem(opts, source, hit.id, tracker);
    }),
  );

  const chunks: QueryChunk[] = [];
  items.forEach((item, i) => {
    const hit = top[i];
    if (!item || !hit) return;
    for (const text of chunkItem(item, question)) {
      chunks.push({
        source: hit.source,
        itemId: item.id,
        title: item.title,
        ref: item.ref,
        updatedAt: item.updatedAt.toISOString(),
        kind: item.kind,
        text,
      });
    }
  });

  return {
    routed: sources.map((s) => s.name),
    timedOut: [...tracker.timedOut],
    failed: [...tracker.failed],
    hitCount,
    chunks,
  };
};
