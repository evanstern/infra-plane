// Runbook search and document reads over the context-source port (spec 053 D5). Only sources that
// hold documents (capabilities().kind === "document") are searched: live-state sources are read
// through their own tools. A document is a runbook when the configured text is in its title or
// path (its locator or id), case-insensitive. A source that fails is skipped and named, never
// fatal: an agent still gets the answers of the others. A document id is `<source>:<item id>`.
import type { ContextSourcePort, SourceItem } from "../ports/context-source.js";

export const DEFAULT_RUNBOOK_MATCH = "runbook";
/** Hits per source that are fetched to see whether they are runbooks. */
export const RUNBOOK_CANDIDATES_PER_SOURCE = 10;
export const RUNBOOK_RESULTS_MAX = 10;
/** Runbooks `listRunbooks` returns. */
export const RUNBOOK_LIST_MAX = 50;
/** The word a runnable block carries in its fence, searched for by `listRunbooks` (spec 118). */
export const RUNBOOK_CELL_QUERY = "infra-plane";
/** Characters of a document `get_document` returns; the rest is cut and says so. */
export const DOCUMENT_TEXT_MAX = 50_000;
const SNIPPET_MAX = 300;

export interface RunbookHit {
  readonly id: string;
  readonly title: string;
  readonly source: string;
  readonly locator: string;
  readonly snippet: string | null;
  /** 1-based, across sources, in source order then the source's own rank. */
  readonly rank: number;
}

export interface DocumentRead {
  readonly id: string;
  readonly title: string;
  readonly source: string;
  readonly locator: string;
  readonly url: string | null;
  readonly version: string;
  readonly updatedAt: string;
  /** Seconds between the document's update time and now. */
  readonly ageSeconds: number;
  readonly text: string;
  readonly truncated: boolean;
  readonly isRunbook: boolean;
}

export interface DocumentService {
  /** Ranked documents whose title or path mark them as runbooks. */
  findRunbooks(query: string): Promise<{ hits: RunbookHit[]; skipped: string[] }>;
  /**
   * Every runbook the sources hold, for the Runbooks list (spec 118): documents that match the
   * runbook word, and documents that carry a runnable `infra-plane` block, whose own title marks
   * them as runbooks. Unranked beyond source order.
   */
  listRunbooks(): Promise<{ hits: RunbookHit[]; skipped: string[] }>;
  /** Null when no source has the document. */
  get(id: string): Promise<DocumentRead | null>;
}

export interface DocumentServiceOptions {
  readonly sources: readonly ContextSourcePort[];
  readonly deadlineMs: number;
  readonly clock: () => Date;
  /** Default "runbook". */
  readonly runbookMatch?: string;
}

const isDocumentSource = (s: ContextSourcePort): boolean => s.capabilities().kind === "document";

export const createDocumentService = (opts: DocumentServiceOptions): DocumentService => {
  const match = (opts.runbookMatch ?? DEFAULT_RUNBOOK_MATCH).toLowerCase();
  const sources = opts.sources.filter(isDocumentSource);
  const deadline = () => new Date(opts.clock().getTime() + opts.deadlineMs);
  const marksRunbook = (title: string, locator: string, id: string): boolean =>
    [title, locator, id].some((t) => t.toLowerCase().includes(match));
  const idOf = (source: ContextSourcePort, itemId: string) => `${source.name}:${itemId}`;

  const read = (source: ContextSourcePort, item: SourceItem): DocumentRead => {
    const now = opts.clock().getTime();
    return {
      id: idOf(source, item.id),
      title: item.title,
      source: source.name,
      locator: item.ref.locator,
      url: item.ref.url,
      version: item.ref.version,
      updatedAt: item.updatedAt.toISOString(),
      ageSeconds: Math.max(0, Math.round((now - item.updatedAt.getTime()) / 1000)),
      text: item.content.slice(0, DOCUMENT_TEXT_MAX),
      truncated: item.content.length > DOCUMENT_TEXT_MAX,
      isRunbook: marksRunbook(item.title, item.ref.locator, item.id),
    };
  };

  const collect = async (
    queries: readonly string[],
    max: number,
  ): Promise<{ hits: RunbookHit[]; skipped: string[] }> => {
    const skipped: string[] = [];
    const hits: RunbookHit[] = [];
    const seen = new Set<string>();
    for (const source of sources) {
      try {
        for (const query of queries) {
          const found = (await source.search(query, deadline())).slice(
            0,
            RUNBOOK_CANDIDATES_PER_SOURCE,
          );
          for (const h of found) {
            if (seen.has(idOf(source, h.id))) continue;
            const item = await source.fetch(h.id, deadline());
            if (!item || !marksRunbook(item.title, item.ref.locator, item.id)) continue;
            seen.add(idOf(source, h.id));
            hits.push({
              id: idOf(source, item.id),
              title: item.title,
              source: source.name,
              locator: item.ref.locator,
              snippet: h.snippet === null ? null : h.snippet.slice(0, SNIPPET_MAX),
              rank: 0,
            });
          }
        }
      } catch {
        skipped.push(source.name);
      }
    }
    return { hits: hits.slice(0, max).map((h, i) => ({ ...h, rank: i + 1 })), skipped };
  };

  return {
    findRunbooks: (query) => collect([query], RUNBOOK_RESULTS_MAX),
    listRunbooks: () => collect([match, RUNBOOK_CELL_QUERY], RUNBOOK_LIST_MAX),

    async get(id) {
      // The source name is the longest configured name that prefixes `<name>:`.
      const owner = [...sources]
        .sort((a, b) => b.name.length - a.name.length)
        .find((s) => id.startsWith(`${s.name}:`));
      if (!owner) return null;
      try {
        const item = await owner.fetch(id.slice(owner.name.length + 1), deadline());
        return item ? read(owner, item) : null;
      } catch {
        return null;
      }
    },
  };
};
