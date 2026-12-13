// Knowledge-graph source port (spec 132, ADR-0125): a context engine that has a graph of its own
// can add edges between entities. Separate from the context-source port, which ADR-0015 settles.
// The app's dependency map is the spine; this port only adds to it.
import type { DependencyEntityKey, DependencyRelation } from "@infra-plane/contracts";

export interface EngineEdge {
  readonly from: DependencyEntityKey;
  readonly to: DependencyEntityKey;
  readonly relation: DependencyRelation;
  /** A short label for the link, or null. */
  readonly via: string | null;
}

export interface KnowledgeGraphSourcePort {
  /** Stable name from configuration, shown to the operator as the edge's engine. */
  readonly name: string;
  /**
   * The edges the engine knows between entities named by their keys. An edge naming a key the
   * dependency graph does not hold is dropped by the service. A failure throws a PortError; the
   * service names the source as skipped and goes on.
   */
  edges(deadline: Date): Promise<EngineEdge[]>;
}
