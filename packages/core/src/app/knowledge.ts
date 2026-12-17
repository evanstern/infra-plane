// The knowledge service (spec 120): the assistant's own search of the knowledge sources, inside
// the tool loop. It runs the retrieval the answer path runs (`searchAndFuse` and `fetchSourceItem`
// of qa-query.ts: same sources, deadlines, fusion, entity names, fetch cache and per-source failure
// handling) for a query the model writes. Only knowledge sources are searched: document sources
// that are not the operator's personal notes. Live-state sources have their own tools.
import type { ContextSourcePort, SourceItem } from "../ports/context-source.js";
import {
  createFetchCache,
  createMissTracker,
  type FetchCache,
  fetchSourceItem,
  searchAndFuse,
  withDeadline,
} from "./qa-query.js";

export const KNOWLEDGE_DEFAULT_LIMIT = 5;
export const KNOWLEDGE_MAX_LIMIT = 10;
/** How long the estate's entity names are kept, as on the answer path. */
const NAMES_TTL_MS = 60_000;

export interface KnowledgeHit {
  readonly source: string;
  readonly itemId: string;
  readonly title: string;
  readonly snippet: string | null;
  /** The hit does not carry a time; the fetch does. Null here. */
  readonly updatedAt: string | null;
}

export interface KnowledgeSearchResult {
  readonly hits: readonly KnowledgeHit[];
  /** Sources that missed their deadline. */
  readonly timedOut: readonly string[];
  /** Sources that threw. */
  readonly failed: readonly string[];
  /** The knowledge sources asked. */
  readonly searched: readonly string[];
}

export interface KnowledgeFetchResult {
  /** The item, or null when the source no longer has it, missed its deadline or threw. */
  readonly item: SourceItem | null;
  readonly timedOut: boolean;
  readonly failed: boolean;
}

export interface KnowledgeService {
  /** Names of the knowledge sources the tools may read, in configuration order. */
  names(): readonly string[];
  /** `sources` names the sources to ask; every name must be one of `names()`. */
  search(
    query: string,
    options?: {
      readonly sources?: readonly string[];
      readonly limit?: number;
      /**
       * Also ask the opt-in sources (spec 179 D3) when no names are given. Default false: only the
       * assistant, speaking for an operator, searches memory without naming it.
       */
      readonly includeOptIn?: boolean;
    },
  ): Promise<KnowledgeSearchResult>;
  /** Null when `source` is not a knowledge source. */
  fetch(source: string, itemId: string): Promise<KnowledgeFetchResult | null>;
}

export interface KnowledgeOptions {
  readonly sources: readonly ContextSourcePort[];
  readonly deadlineMs: number;
  readonly clock: () => Date;
  readonly cache?: FetchCache;
  readonly entityNames?: () => Promise<readonly string[]>;
}

/** A knowledge source holds documents and is not the operator's personal material (spec 071 D4). */
export const isKnowledgeSource = (source: ContextSourcePort): boolean => {
  const c = source.capabilities();
  return c.kind === "document" && c.personal !== true;
};

export const createKnowledgeService = (opts: KnowledgeOptions): KnowledgeService => {
  const sources = opts.sources.filter(isKnowledgeSource);
  const byName = new Map(sources.map((s) => [s.name, s]));
  const cache = opts.cache ?? createFetchCache(opts.clock);
  let namesCache: { names: readonly string[]; at: number } | null = null;
  const entityNames = async (): Promise<readonly string[]> => {
    const read = opts.entityNames;
    if (!read) return [];
    const now = opts.clock().getTime();
    if (namesCache && now - namesCache.at < NAMES_TTL_MS) return namesCache.names;
    let names: readonly string[] = [];
    try {
      names = await withDeadline(read, opts.deadlineMs);
    } catch {
      names = [];
    }
    namesCache = { names, at: now };
    return names;
  };
  const queryOptions = (list: readonly ContextSourcePort[], names: readonly string[]) => ({
    sources: list,
    deadlineMs: opts.deadlineMs,
    clock: opts.clock,
    cache,
    entityNames: names,
  });

  return {
    names: () => sources.map((s) => s.name),
    async search(query, options = {}) {
      const wanted = options.sources;
      const asked = wanted
        ? sources.filter((s) => wanted.includes(s.name))
        : sources.filter((s) => options.includeOptIn === true || s.capabilities().optIn !== true);
      const limit = options.limit ?? KNOWLEDGE_DEFAULT_LIMIT;
      const tracker = createMissTracker();
      const { top, hits } = await searchAndFuse(
        queryOptions(asked, await entityNames()),
        query,
        tracker,
      );
      return {
        hits: top.slice(0, limit).map((f) => {
          const hit = hits.get(`${f.source}\u0000${f.id}`);
          return {
            source: f.source,
            itemId: f.id,
            title: hit?.title ?? f.id,
            snippet: hit?.snippet ?? null,
            updatedAt: null,
          };
        }),
        timedOut: [...tracker.timedOut],
        failed: [...tracker.failed],
        searched: asked.map((s) => s.name),
      };
    },
    async fetch(source, itemId) {
      const port = byName.get(source);
      if (!port) return null;
      const tracker = createMissTracker();
      const item = await fetchSourceItem(queryOptions([port], []), port, itemId, tracker);
      return { item, timedOut: tracker.timedOut.has(source), failed: tracker.failed.has(source) };
    },
  };
};
