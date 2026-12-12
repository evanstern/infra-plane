// The dependency service (spec 055): the one door to the graph. Sources are read from existing
// services; nothing is stored. A later card adds a source by appending to the list.
import {
  type BlastRadiusView,
  DEPENDENCY_ENTITY_KEY_RE,
  type DependenciesResponse,
  type DependencyGraphView,
  type DependencySourceName,
  type PlanAction,
} from "@infra-plane/contracts";
import { GateError } from "../../domain/plan.js";
import { blastRadiusOf } from "./blast-radius.js";
import { buildGraph } from "./graph.js";
import { blastEffectOf } from "./sentences.js";
import {
  catalogSource,
  type DependencyInputs,
  type DependencySource,
  hypervisorSource,
  runtimeSource,
  SourceFailure,
} from "./sources.js";

export interface DependencyService {
  /** The whole graph, read now from the sources' cached state. */
  graph(): Promise<DependencyGraphView>;
  /**
   * What `entity` needs and what needs it. Throws a GateError: `dependencies.bad_entity` for an
   * unparseable key, `dependencies.not_found` for one the graph does not hold.
   */
  dependencies(entity: string): Promise<DependenciesResponse>;
  /**
   * What `entity` takes with it when `action` runs on it (default: it goes away). Throws the same
   * two GateErrors as `dependencies`.
   */
  blastRadius(entity: string, action?: PlanAction): Promise<BlastRadiusView>;
  /**
   * For a plan (research R3): never throws and never refuses an entity the graph lacks; sources
   * that failed are named in `missing` and `complete` is false.
   */
  blastRadiusForPlan(entity: string, action: PlanAction): Promise<BlastRadiusView>;
}

export interface DependencyServiceOptions extends DependencyInputs {
  readonly clock: () => Date;
  /**
   * The built-in sources switched on (FR-014). Absent: every source whose port is given. A source
   * named here whose port is absent is reported as missing; one left out is not read at all.
   */
  readonly enabled?: readonly DependencySourceName[];
  /** Extra sources (shares, IaC) appended after the built-in three. */
  readonly sources?: readonly DependencySource[];
}

const absentCatalogSource: DependencySource = {
  name: "catalog",
  async read() {
    throw new SourceFailure("The service catalog is not configured.");
  },
};

export const createDependencyService = (opts: DependencyServiceOptions): DependencyService => {
  const sources = (): DependencySource[] => {
    const on = (n: DependencySourceName): boolean => !opts.enabled || opts.enabled.includes(n);
    // Without an explicit list the runtime source is always built (it reports a missing runtime),
    // and the catalog source exists only when a catalog is given.
    const cat = catalogSource(opts);
    const named = opts.enabled?.includes("catalog") && !cat;
    return [
      ...(on("hypervisor") ? [hypervisorSource(opts)] : []),
      ...(on("runtime") ? [runtimeSource(opts)] : []),
      ...(on("catalog") && cat ? [cat] : []),
      ...(named ? [absentCatalogSource] : []),
      ...(opts.sources ?? []),
    ];
  };
  const graph = (): Promise<DependencyGraphView> => buildGraph(sources(), opts.clock());
  /** The graph, once `entity` is known to be a key it holds. */
  const known = async (entity: string): Promise<DependencyGraphView> => {
    if (!DEPENDENCY_ENTITY_KEY_RE.test(entity)) {
      throw new GateError("dependencies.bad_entity", "That is not a valid entity key.");
    }
    const g = await graph();
    if (!g.entities.some((e) => e.key === entity)) {
      throw new GateError("dependencies.not_found", "That entity is not in the dependency graph.");
    }
    return g;
  };
  return {
    graph,
    async blastRadius(entity, action) {
      const g = await known(entity);
      return blastRadiusOf(g, entity, blastEffectOf(action), opts.clock());
    },
    async blastRadiusForPlan(entity, action) {
      const g = await graph();
      return blastRadiusOf(g, entity, blastEffectOf(action), opts.clock());
    },
    async dependencies(entity) {
      const g = await known(entity);
      return {
        entity: entity as DependenciesResponse["entity"],
        needs: g.edges.filter((e) => e.from === entity),
        neededBy: g.edges.filter((e) => e.to === entity),
        missing: g.missing,
      };
    },
  };
};
