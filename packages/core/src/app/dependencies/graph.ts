// The dependency graph builder (spec 055, research R2): runs every source in parallel, merges
// entities and edges, and reports a source that failed or answered in part in `missing`. The graph
// is read on demand and never stored (FR-002).
import type {
  DependencyEdge,
  DependencyEntity,
  DependencyGraphView,
  MissingSource,
} from "@infra-plane/contracts";
import { redactSecrets } from "../../domain/redact.js";
import type { DependencySource } from "./sources.js";

const KINDS = ["node", "vm", "host", "stack", "workload", "service"] as const;

/** An entity for a key that only an edge named (an unknown service, a stack no source listed). */
const entityOfKey = (key: string): DependencyEntity => {
  const at = key.indexOf(":");
  const kind = key.slice(0, at);
  const rest = key.slice(at + 1);
  const name = kind === "stack" || kind === "workload" ? rest.slice(rest.indexOf("/") + 1) : rest;
  return {
    key,
    kind: (KINDS as readonly string[]).includes(kind) ? kind : "entity",
    name,
  } as DependencyEntity;
};

const reasonOf = (e: unknown): string =>
  redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 300);

export const buildGraph = async (
  sources: readonly DependencySource[],
  now: Date,
): Promise<DependencyGraphView> => {
  const results = await Promise.all(
    sources.map(async (s) => {
      try {
        return { source: s.name, ok: true as const, result: await s.read() };
      } catch (e) {
        return { source: s.name, ok: false as const, reason: reasonOf(e) };
      }
    }),
  );
  const entities = new Map<string, DependencyEntity>();
  const edges = new Map<string, DependencyEdge>();
  const missing: MissingSource[] = [];
  for (const r of results) {
    if (!r.ok) {
      missing.push({ source: r.source, reason: r.reason });
      continue;
    }
    if (r.result.partial) missing.push({ source: r.source, reason: reasonOf(r.result.partial) });
    for (const e of r.result.entities) if (!entities.has(e.key)) entities.set(e.key, e);
    for (const e of r.result.edges) {
      edges.set(`${e.from}\u0000${e.to}\u0000${e.relation}\u0000${e.via ?? ""}`, e);
    }
  }
  for (const e of edges.values()) {
    for (const key of [e.from, e.to]) if (!entities.has(key)) entities.set(key, entityOfKey(key));
  }
  return {
    entities: [...entities.values()].sort((a, b) => a.key.localeCompare(b.key)),
    edges: [...edges.values()],
    missing,
    readAt: now.toISOString(),
  };
};
