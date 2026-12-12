// Blast radius (spec 055, FR-003, FR-004, research R3 and R4): from a target, walk "needed by"
// edges breadth first. Each entity is listed once, at the first (lowest) hop that reaches it, with
// the relation it was reached by and one sentence from the fixed table. Pure: the caller hands in
// the graph as it was read.
import {
  BLAST_RADIUS_MAX,
  type BlastEffect,
  type BlastRadiusEntry,
  type BlastRadiusView,
  type DependencyEdge,
  type DependencyGraphView,
} from "@infra-plane/contracts";
import { relationSentence } from "./sentences.js";

interface Step {
  readonly edge: DependencyEdge;
  readonly hop: number;
  /** The name of what the entity needs: the entity the edge points at, or the workload target. */
  readonly parent: string;
}

export const blastRadiusOf = (
  graph: DependencyGraphView,
  target: string,
  effect: BlastEffect,
  now: Date,
): BlastRadiusView => {
  const entities = new Map(graph.entities.map((e) => [e.key, e] as const));
  const nameOf = (key: string): string =>
    entities.get(key)?.name ?? key.slice(key.indexOf(":") + 1);
  const hasTarget = entities.has(target);
  const base = {
    target: target as BlastRadiusView["target"],
    effect,
    complete: graph.missing.length === 0,
    missing: graph.missing,
    computedAt: now.toISOString(),
  };
  if (effect === "none") {
    return {
      ...base,
      entries: [],
      untouched: Math.max(0, graph.entities.length - (hasTarget ? 1 : 0)),
      truncated: false,
    };
  }

  const incoming = new Map<string, DependencyEdge[]>();
  for (const e of graph.edges) incoming.set(e.to, [...(incoming.get(e.to) ?? []), e]);

  const visited = new Set<string>([target]);
  const queue: Step[] = [];
  const enqueueNeeders = (key: string, hop: number, parent: string, only?: string): void => {
    for (const edge of incoming.get(key) ?? []) {
      if (only !== undefined && edge.relation !== only) continue;
      queue.push({ edge, hop, parent });
    }
  };

  if (target.startsWith("workload:")) {
    // A workload restart touches the services on its stack, not the stack's other workloads.
    const stacks = graph.edges.filter((e) => e.from === target && e.relation === "runs-on");
    for (const s of stacks) {
      visited.add(s.to);
      enqueueNeeders(s.to, 1, nameOf(target), "placed-on");
    }
  } else {
    enqueueNeeders(target, 1, nameOf(target));
  }

  const all: BlastRadiusEntry[] = [];
  for (let i = 0; i < queue.length; i++) {
    const step = queue[i];
    if (!step) break;
    const { edge, hop, parent } = step;
    if (visited.has(edge.from)) continue;
    visited.add(edge.from);
    const e = entities.get(edge.from);
    all.push({
      key: edge.from,
      kind: e?.kind ?? edge.from.slice(0, edge.from.indexOf(":")),
      name: e?.name ?? nameOf(edge.from),
      relation: edge.relation,
      via: edge.via,
      hop,
      sentence: relationSentence(edge.relation, effect, { parent, via: edge.via }),
    });
    enqueueNeeders(edge.from, hop + 1, nameOf(edge.from));
  }

  return {
    ...base,
    entries: all.slice(0, BLAST_RADIUS_MAX),
    untouched: Math.max(0, graph.entities.length - (hasTarget ? 1 : 0) - all.length),
    truncated: all.length > BLAST_RADIUS_MAX,
  };
};
