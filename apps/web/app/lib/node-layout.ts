import type { HvTemplatesResponse, Inventory, NodeHousekeepingView } from "~/lib/api";

/** What the node layout route hands its tab routes through the outlet context. */
export interface NodeLayoutData {
  node: Inventory["nodes"][number];
  inventory: Inventory;
  canBackUp: boolean;
  /** The hypervisor's templates (spec 076); null when they could not be read. */
  templates?: HvTemplatesResponse | null;
  /** A provisioning profile is configured, so the node offers "New VM" (spec 076). */
  canProvision?: boolean;
  /** The node's housekeeping (spec 110); null when it is not configured or could not be read. */
  housekeeping?: NodeHousekeepingView | null;
}
