// Dependency map wiring (spec 055): the dependency service over the hypervisor inventory, the
// runtime inventory and the service catalog. It needs no configuration of its own: it exists
// whenever the hypervisor does. The catalog is built after the write gate (start-up builds the gate
// first, to run recovery), and the gate needs the blast radius, so the catalog is bound late:
// until then the catalog source is empty and reports nothing missing.

import type { BlastRadiusView, DependencySourceName, PlanAction } from "@infra-plane/contracts";
import {
  type CatalogService,
  type CatalogSnapshot,
  createDependencyService,
  type DependencyService,
  type InventoryService,
  type RuntimeInventoryService,
} from "@infra-plane/core";

export interface DependencyWiring {
  readonly service: DependencyService;
  /** The gate's `blastRadius` option: never throws for a source that failed. */
  readonly blastRadiusForPlan: (entity: string, action: PlanAction) => Promise<BlastRadiusView>;
  /** createApp calls this with the catalog it built or was handed; absent means none. */
  bindCatalog(catalog: CatalogService | undefined): void;
}

export interface DependencyWiringOptions {
  readonly inventory: InventoryService;
  readonly runtime?: RuntimeInventoryService | null;
  readonly clock: () => Date;
  /** IP_DEPENDENCY_SOURCES; null or absent means every source whose port is configured. */
  readonly sources?: readonly DependencySourceName[] | null;
}

const NO_CATALOG: CatalogSnapshot = {
  entries: [],
  unreadable: [],
  readAt: null,
  unreachable: null,
};

export const buildDependencies = (opts: DependencyWiringOptions): DependencyWiring => {
  let catalog: CatalogService | undefined;
  const service = createDependencyService({
    inventory: opts.inventory,
    ...(opts.runtime ? { runtime: opts.runtime } : {}),
    catalog: { list: async () => (catalog ? catalog.list() : NO_CATALOG) },
    clock: opts.clock,
    ...(opts.sources ? { enabled: opts.sources } : {}),
  });
  return {
    service,
    blastRadiusForPlan: (entity, action) => service.blastRadiusForPlan(entity, action),
    bindCatalog: (c) => {
      catalog = c;
    },
  };
};
