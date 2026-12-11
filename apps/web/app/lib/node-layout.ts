import type { Inventory } from "~/lib/api";

/** What the node layout route hands its tab routes through the outlet context. */
export interface NodeLayoutData {
  node: Inventory["nodes"][number];
  inventory: Inventory;
  canBackUp: boolean;
}
