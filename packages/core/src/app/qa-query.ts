// The Q&A query path (specs/007-cited-qa/research.md R4, R5, R10; FR-014 to FR-018).
//
// Every source is queried on every turn, in parallel, each under its own deadline. A source that
// misses its deadline is abandoned and named in `timedOut`; a source that throws is named in
// `failed`. The ranked lists are fused with RRF, the top hits are fetched in parallel, and each
// item is split into chunks. Indexed ("document") items are cached in process memory for ten
// minutes; live items are never cached.
import { chunkItem } from "../domain/chunk.js";
import { fuseRankings } from "../domain/rrf.js";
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
}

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

export const runQuery = async (opts: QueryOptions, question: string): Promise<QueryOutcome> => {
  const { sources, deadlineMs, clock, cache } = opts;
  const deadline = () => new Date(clock().getTime() + deadlineMs);
  const timedOut = new Set<string>();
  const failed = new Set<string>();
  const miss = (name: string, err: unknown): void => {
    if (err instanceof DeadlineMissed) {
      failed.delete(name);
      timedOut.add(name);
    } else if (!timedOut.has(name)) {
      failed.add(name);
    }
  };

  const searched = await Promise.all(
    sources.map(async (source): Promise<{ source: string; hits: readonly SourceHit[] }> => {
      try {
        const d = deadline();
        return {
          source: source.name,
          hits: await withDeadline(() => source.search(question, d), deadlineMs),
        };
      } catch (err) {
        miss(source.name, err);
        return { source: source.name, hits: [] };
      }
    }),
  );
  const hitCount = searched.reduce((n, s) => n + s.hits.length, 0);
  const top = fuseRankings(searched).slice(0, TOP_FETCH);
  const byName = new Map(sources.map((s) => [s.name, s]));

  const items = await Promise.all(
    top.map(async (hit): Promise<SourceItem | null> => {
      const source = byName.get(hit.source);
      if (!source) return null;
      // Live items are never cached (R10); the source's declared kind decides eligibility.
      const cacheable = source.capabilities().kind === "document";
      if (cacheable) {
        const cached = cache.get(source.name, hit.id);
        if (cached) return cached;
      }
      try {
        const d = deadline();
        const item = await withDeadline(() => source.fetch(hit.id, d), deadlineMs);
        if (item && cacheable && item.kind === "document") cache.set(source.name, hit.id, item);
        return item;
      } catch (err) {
        miss(source.name, err);
        return null;
      }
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
    timedOut: [...timedOut],
    failed: [...failed],
    hitCount,
    chunks,
  };
};
