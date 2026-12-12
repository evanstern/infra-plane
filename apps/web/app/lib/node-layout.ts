import type { HvTemplatesResponse, Inventory } from "~/lib/api";

/** What the node layout route hands its tab routes through the outlet context. */
export interface NodeLayoutData {
  node: Inventory["nodes"][number];
  inventory: Inventory;
  canBackUp: boolean;
  /** The hypervisor's templates (spec 076); null when they could not be read. */
  templates?: HvTemplatesResponse | null;
  /** A provisioning profile is configured, so the node offers "New VM" (spec 076). */
  canProvision?: boolean;
}
