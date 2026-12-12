// The dependency service (spec 055): the one door to the graph. Sources are read from existing
// services; nothing is stored. A later card adds a source by appending to the list.
import {
  DEPENDENCY_ENTITY_KEY_RE,
  type DependenciesResponse,
  type DependencyGraphView,
} from "@infra-plane/contracts";
import { GateError } from "../../domain/plan.js";
import { buildGraph } from "./graph.js";
import {
  catalogSource,
  type DependencyInputs,
  type DependencySource,
  hypervisorSource,
  runtimeSource,
} from "./sources.js";

export interface DependencyService {
  /** The whole graph, read now from the sources' cached state. */
  graph(): Promise<DependencyGraphView>;
  /**
   * What `entity` needs and what needs it. Throws a GateError: `dependencies.bad_entity` for an
   * unparseable key, `dependencies.not_found` for one the graph does not hold.
   */
  dependencies(entity: string): Promise<DependenciesResponse>;
}

export interface DependencyServiceOptions extends DependencyInputs {
  readonly clock: () => Date;
  /** Extra sources (shares, IaC) appended after the built-in three. */
  readonly sources?: readonly DependencySource[];
}

export const createDependencyService = (opts: DependencyServiceOptions): DependencyService => {
  const sources = (): DependencySource[] => {
    const cat = catalogSource(opts);
    return [
      hypervisorSource(opts),
      runtimeSource(opts),
      ...(cat ? [cat] : []),
      ...(opts.sources ?? []),
    ];
  };
  const graph = (): Promise<DependencyGraphView> => buildGraph(sources(), opts.clock());
  return {
    graph,
    async dependencies(entity) {
      if (!DEPENDENCY_ENTITY_KEY_RE.test(entity)) {
        throw new GateError("dependencies.bad_entity", "That is not a valid entity key.");
      }
      const g = await graph();
      if (!g.entities.some((e) => e.key === entity)) {
        throw new GateError(
          "dependencies.not_found",
          "That entity is not in the dependency graph.",
        );
      }
      return {
        entity: entity as DependenciesResponse["entity"],
        needs: g.edges.filter((e) => e.from === entity),
        neededBy: g.edges.filter((e) => e.to === entity),
        missing: g.missing,
      };
    },
  };
};
