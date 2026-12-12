// The Dependencies tab and the map (spec 055): the loaders the layouts and tabs share, and the
// words each relation and origin are shown as. Pure helpers plus small loaders; no React. Loaders
// live here, not in route modules (route-chunk splitting).
import type { DependenciesResponse, DependencyEdge } from "@infra-plane/contracts";
import { getDependencies, getServices } from "~/lib/api";

/** The relation as a row says it. */
export const RELATION_WORDS: Record<DependencyEdge["relation"], string> = {
  "runs-on": "runs on",
  "mounts-volume": "mounts volume",
  "joins-network": "joins network",
  "placed-on": "placed on",
  "depends-on": "depends on",
};

export const ORIGIN_WORDS: Record<DependencyEdge["origin"], string> = {
  discovered: "Discovered",
  declared: "Declared",
};

/** "mounts volume shared-assets", "depends on routes to": the relation, then its `via`. */
export const relationText = (edge: Pick<DependencyEdge, "relation" | "via">): string =>
  edge.via ? `${RELATION_WORDS[edge.relation]} ${edge.via}` : RELATION_WORDS[edge.relation];

/** True when the entity has at least one edge either way: the tab is hidden otherwise. */
export const hasDependencyEdges = (res: DependenciesResponse | null): boolean =>
  res !== null && (res.needs.length > 0 || res.neededBy.length > 0);

/**
 * The entity's dependencies for a layout or tab loader. A failed read, and an entity the graph
 * does not hold, are null: the tab simply stays hidden.
 */
export async function loadDependenciesOrNull(key: string): Promise<DependenciesResponse | null> {
  try {
    return await getDependencies(key);
  } catch {
    return null;
  }
}

export interface DependenciesTabData {
  response: DependenciesResponse;
  /** Catalog service names, to tell a declared link to an unknown service; null when unread. */
  knownServices: string[] | null;
}

/** The tab's own read: the dependencies and the catalog's names. */
export async function loadDependenciesTab(key: string): Promise<DependenciesTabData> {
  const [response, services] = await Promise.all([
    getDependencies(key),
    getServices().then(
      (l) => l.entries.map((s) => s.name),
      () => null,
    ),
  ]);
  return { response, knownServices: services };
}
