// A fake knowledge-graph source (spec 132, ADR-0125): fixed edges for the demo and for tests.
import { type EngineEdge, type KnowledgeGraphSourcePort, PortError } from "@infra-plane/core";

export interface FakeKnowledgeGraphSource extends KnowledgeGraphSourcePort {
  /** true: every call throws Unreachable. */
  setDown(down: boolean): void;
  /** true: every call hangs past any deadline. */
  setSlow(slow: boolean): void;
}

/** Name of the demo engine; the edge's `engine` field shows it. */
export const DEMO_KNOWLEDGE_GRAPH_NAME = "docs-graph";

/** The demo engine's edges: placeholder entities of the fake hypervisor and catalog. */
export const DEMO_ENGINE_EDGES: readonly EngineEdge[] = [
  { from: "vm:9001", to: "vm:9002", relation: "depends-on", via: "reads its database" },
  { from: "service:proxy", to: "service:dns", relation: "depends-on", via: "resolves names" },
];

export const createFakeKnowledgeGraphSource = (
  options: { name?: string; edges?: readonly EngineEdge[] } = {},
): FakeKnowledgeGraphSource => {
  const name = options.name ?? DEMO_KNOWLEDGE_GRAPH_NAME;
  const edges = options.edges ?? DEMO_ENGINE_EDGES;
  let down = false;
  let slow = false;
  return {
    name,
    async edges(_deadline) {
      if (down) throw new PortError("Unreachable", `${name} is down`);
      if (slow) await new Promise<void>((r) => setTimeout(r, 60_000).unref());
      return edges.map((e) => ({ ...e }));
    },
    setDown(v) {
      down = v;
    },
    setSlow(v) {
      slow = v;
    },
  };
};
