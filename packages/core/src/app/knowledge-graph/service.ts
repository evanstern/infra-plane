// The knowledge-graph service (spec 132, ADR-0125): the dependency map with documents added.
// Nothing is stored. The spine is the dependency service's graph; a context engine's own edges
// join it through the knowledge-graph source port; documents are linked to entities three ways:
// the catalog's `docs` lists (basis "catalog"), a document's front matter `entities` (basis
// "declared") and, for the focused entity only, a search of the document sources (a hit whose
// front matter does not list the entity is a guess, basis "search"). A whole-estate read never
// searches. Personal sources are never searched: they are read only on an operator's opt-in
// (spec 071), and a map has no one to ask.
import {
  DEPENDENCY_ENTITY_KEY_RE,
  type DependencyEntity,
  type DependencyGraphView,
  KNOWLEDGE_GRAPH_DOCUMENTS_MAX,
  KNOWLEDGE_GRAPH_ENTITIES_MAX,
  KNOWLEDGE_GRAPH_HITS_PER_SOURCE,
  type KnowledgeDocument,
  type KnowledgeEdge,
  type KnowledgeGraphRequest,
  type KnowledgeGraphView,
  type KnowledgeLink,
  type KnowledgeLinkBasis,
} from "@infra-plane/contracts";
import { GateError } from "../../domain/plan.js";
import type { ContextSourcePort } from "../../ports/context-source.js";
import type { KnowledgeGraphSourcePort } from "../../ports/knowledge-graph-source.js";
import type { CatalogSnapshot } from "../catalog.js";
import type { DependencyService } from "../dependencies/service.js";
import { declaredEntities } from "./front-matter.js";

/** The whole time a read may spend searching and fetching documents, and asking the engine. */
export const KNOWLEDGE_GRAPH_DEADLINE_MS = 5_000;

export interface KnowledgeGraphService {
  /**
   * Throws a GateError: `dependencies.bad_entity` for an unparseable focus, `dependencies.not_found`
   * for one the graph does not hold.
   */
  view(request: Partial<KnowledgeGraphRequest>): Promise<KnowledgeGraphView>;
}

export interface KnowledgeGraphServiceOptions {
  readonly dependencies: Pick<DependencyService, "graph">;
  readonly catalog?: { list(): Promise<CatalogSnapshot> };
  /** The context sources Q&A uses; only non-personal document sources are searched. */
  readonly sources: readonly ContextSourcePort[];
  /** A context engine's own graph; absent: no engine edges. */
  readonly engine?: KnowledgeGraphSourcePort | null;
  readonly clock: () => Date;
  /** Default 5,000 ms. */
  readonly deadlineMs?: number;
}

const BASIS_RANK: Record<KnowledgeLinkBasis, number> = { declared: 0, catalog: 1, search: 2 };

const isSearchable = (s: ContextSourcePort): boolean => {
  const caps = s.capabilities();
  return caps.kind === "document" && caps.personal !== true;
};

/** The dependency edge's own fields as a knowledge edge. */
const dependencyEdge = (e: DependencyGraphView["edges"][number]): KnowledgeEdge => ({
  from: e.from,
  to: e.to,
  relation: e.relation,
  origin: e.origin,
  via: e.via,
  engine: null,
});

/** Entities within `depth` steps of `focus`, nearest first, ignoring edge direction. */
const neighbourhood = (
  focus: string,
  depth: number,
  edges: readonly KnowledgeEdge[],
): { order: string[]; dist: Map<string, number> } => {
  const adj = new Map<string, string[]>();
  const add = (a: string, b: string) => {
    const l = adj.get(a);
    if (l) l.push(b);
    else adj.set(a, [b]);
  };
  for (const e of edges) {
    add(e.from, e.to);
    add(e.to, e.from);
  }
  const dist = new Map<string, number>([[focus, 0]]);
  const order = [focus];
  for (let i = 0; i < order.length; i++) {
    const at = order[i] as string;
    const d = dist.get(at) as number;
    if (d >= depth) continue;
    for (const next of [...(adj.get(at) ?? [])].sort()) {
      if (dist.has(next)) continue;
      dist.set(next, d + 1);
      order.push(next);
    }
  }
  return { order, dist };
};

export const createKnowledgeGraphService = (
  opts: KnowledgeGraphServiceOptions,
): KnowledgeGraphService => {
  const deadlineMs = opts.deadlineMs ?? KNOWLEDGE_GRAPH_DEADLINE_MS;
  const searchable = opts.sources.filter(isSearchable);

  return {
    async view(request) {
      const depth = request.depth ?? 2;
      const hints = request.hints ?? true;
      const focus = request.focus ?? null;
      if (focus !== null && !DEPENDENCY_ENTITY_KEY_RE.test(focus)) {
        throw new GateError("dependencies.bad_entity", "That is not a valid entity key.");
      }
      const started = opts.clock();
      const deadline = new Date(started.getTime() + deadlineMs);
      const skipped: string[] = [];

      const [graph, engineEdges] = await Promise.all([
        opts.dependencies.graph(),
        readEngine(opts.engine ?? null, deadline, deadlineMs, skipped),
      ]);
      if (focus !== null && !graph.entities.some((e) => e.key === focus)) {
        throw new GateError(
          "dependencies.not_found",
          "That entity is not in the dependency graph.",
        );
      }

      // The spine plus the engine's edges between entities the graph holds.
      const known = new Map<string, DependencyEntity>(graph.entities.map((e) => [e.key, e]));
      const seenEdge = new Set(graph.edges.map((e) => `${e.from}|${e.to}|${e.relation}`));
      const edges: KnowledgeEdge[] = graph.edges.map(dependencyEdge);
      for (const e of engineEdges.edges) {
        const id = `${e.from}|${e.to}|${e.relation}`;
        if (seenEdge.has(id) || !known.has(e.from) || !known.has(e.to)) continue;
        seenEdge.add(id);
        edges.push({
          from: e.from,
          to: e.to,
          relation: e.relation,
          origin: "engine",
          via: e.via,
          engine: engineEdges.name,
        });
      }

      // Which entities are drawn.
      let order: string[];
      if (focus === null) {
        order = graph.entities.map((e) => e.key);
      } else {
        order = neighbourhood(focus, depth, edges).order;
      }
      const dropped = Math.max(0, order.length - KNOWLEDGE_GRAPH_ENTITIES_MAX);
      order = order.slice(0, KNOWLEDGE_GRAPH_ENTITIES_MAX);
      const inView = new Set(order);
      const entities = order.flatMap((k) => {
        const e = known.get(k);
        return e ? [e] : [];
      });
      const viewEdges = edges.filter((e) => inView.has(e.from) && inView.has(e.to));

      // Documents, merged by id.
      const docs = new Map<string, KnowledgeDocument>();
      const link = (
        doc: { id: string; source: string; title: string; url: string | null },
        key: string,
        basis: KnowledgeLinkBasis,
      ) => {
        let d = docs.get(doc.id);
        if (!d) {
          d = { ...doc, links: [] };
          docs.set(doc.id, d);
        }
        const existing = d.links.find((l) => l.key === key);
        if (!existing) d.links.push({ key: key as KnowledgeLink["key"], basis });
        else if (BASIS_RANK[basis] < BASIS_RANK[existing.basis]) {
          d.links = d.links.map((l) => (l === existing ? { ...l, basis } : l));
        }
      };

      if (opts.catalog) {
        const snap = await opts.catalog.list();
        for (const entry of snap.entries) {
          const key = `service:${entry.name}`;
          if (!inView.has(key)) continue;
          for (const d of entry.docs) {
            const akashic = d.ref.startsWith("akashic:");
            link(
              {
                id: d.ref,
                source: akashic ? "akashic" : "catalog",
                title: d.title,
                url: akashic ? null : d.ref,
              },
              key,
              "catalog",
            );
          }
        }
      }

      if (focus !== null && searchable.length > 0) {
        const name = known.get(focus)?.name ?? focus;
        const found = await searchDocuments({
          sources: searchable,
          terms: [focus, name],
          deadline,
          deadlineMs,
          skipped,
        });
        for (const f of found) {
          const doc = { id: f.id, source: f.source, title: f.title, url: f.url };
          const declared = declaredEntities(f.content);
          for (const key of declared) if (inView.has(key)) link(doc, key, "declared");
          if (!declared.includes(focus)) link(doc, focus, "search");
        }
      }

      let documents = [...docs.values()];
      if (!hints) {
        documents = documents
          .map((d) => ({ ...d, links: d.links.filter((l) => l.basis !== "search") }))
          .filter((d) => d.links.length > 0);
      }
      const rank = (d: KnowledgeDocument) => Math.min(...d.links.map((l) => BASIS_RANK[l.basis]));
      documents.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title));
      const droppedDocs = Math.max(0, documents.length - KNOWLEDGE_GRAPH_DOCUMENTS_MAX);
      documents = documents.slice(0, KNOWLEDGE_GRAPH_DOCUMENTS_MAX);

      return {
        focus: focus as KnowledgeGraphView["focus"],
        depth,
        entities,
        edges: viewEdges,
        documents,
        missing: graph.missing,
        skipped,
        truncated: { entities: dropped, documents: droppedDocs },
        readAt: opts.clock().toISOString(),
      };
    },
  };
};

/** Resolves with `fallback` when `ms` pass first; never rejects. */
const withTimeout = async <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
    timer.unref?.();
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

const readEngine = async (
  engine: KnowledgeGraphSourcePort | null,
  deadline: Date,
  deadlineMs: number,
  skipped: string[],
): Promise<{ name: string; edges: Awaited<ReturnType<KnowledgeGraphSourcePort["edges"]>> }> => {
  if (!engine) return { name: "", edges: [] };
  const TIMED_OUT = Symbol("timeout");
  try {
    const edges = await withTimeout<Awaited<ReturnType<typeof engine.edges>> | typeof TIMED_OUT>(
      engine.edges(deadline),
      deadlineMs,
      TIMED_OUT,
    );
    if (edges === TIMED_OUT) {
      skipped.push(engine.name);
      return { name: engine.name, edges: [] };
    }
    return { name: engine.name, edges };
  } catch {
    skipped.push(engine.name);
    return { name: engine.name, edges: [] };
  }
};

interface FoundDocument {
  readonly id: string;
  readonly source: string;
  readonly title: string;
  readonly url: string | null;
  readonly content: string;
}

/**
 * Searches every source for each term, takes the top hits per source and fetches them. Sources run
 * in parallel and share one deadline: what has arrived when it passes is kept, a source that has
 * not finished is named in `skipped`, and nothing that arrives later is used.
 */
const searchDocuments = async (args: {
  sources: readonly ContextSourcePort[];
  terms: readonly string[];
  deadline: Date;
  deadlineMs: number;
  skipped: string[];
}): Promise<FoundDocument[]> => {
  const out: FoundDocument[] = [];
  let closed = false;
  const done = new Set<string>();
  const oneSource = async (source: ContextSourcePort): Promise<void> => {
    const ids: string[] = [];
    for (const term of args.terms) {
      const hits = await source.search(term, args.deadline);
      for (const h of hits.slice(0, KNOWLEDGE_GRAPH_HITS_PER_SOURCE)) {
        if (!ids.includes(h.id)) ids.push(h.id);
      }
    }
    const items = await Promise.all(
      ids.slice(0, KNOWLEDGE_GRAPH_HITS_PER_SOURCE).map((id) => source.fetch(id, args.deadline)),
    );
    if (closed) return;
    for (const item of items) {
      if (!item) continue;
      out.push({
        id: `${source.name}:${item.id}`,
        source: source.name,
        title: item.title,
        url: item.ref.url,
        content: item.content,
      });
    }
  };
  const settled = Promise.all(
    args.sources.map(async (s) => {
      try {
        await oneSource(s);
        done.add(s.name);
      } catch {
        done.add(s.name);
        if (!args.skipped.includes(s.name)) args.skipped.push(s.name);
      }
    }),
  );
  await withTimeout(settled, args.deadlineMs, undefined);
  closed = true;
  for (const s of args.sources) {
    if (!done.has(s.name) && !args.skipped.includes(s.name)) args.skipped.push(s.name);
  }
  return out;
};
