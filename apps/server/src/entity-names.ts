// The names the estate knows, for entity-aware retrieval (spec 091 D2): VM names and node names
// from the inventory, service names and the stack and host names they are placed on from the
// service catalog. Built from what the app already reads; a source that is not configured, or
// cannot be read, contributes nothing.
import type { CatalogService, InventoryService } from "@infra-plane/core";

export interface EntityNameSources {
  readonly inventory?: InventoryService;
  readonly catalog?: CatalogService;
}

export const buildEntityNames =
  (sources: EntityNameSources): (() => Promise<readonly string[]>) =>
  async () => {
    const names = new Set<string>();
    if (sources.inventory) {
      const snap = sources.inventory.snapshot();
      for (const vm of snap.vms) names.add(vm.name);
      for (const node of snap.nodes) names.add(node.name);
    }
    if (sources.catalog) {
      try {
        const list = await sources.catalog.list();
        for (const e of list.entries) {
          names.add(e.name);
          const p = e.placement;
          if (p && "stack" in p) names.add(p.stack);
          else if (p && "host" in p) names.add(p.host);
        }
      } catch {
        // An unreadable catalog adds no names.
      }
    }
    return [...names];
  };
