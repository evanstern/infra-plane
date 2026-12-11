import type { Inventory } from "~/lib/api";

/** What the VM layout route hands its tab routes through the outlet context. */
export interface VmLayoutData {
  vm: Inventory["vms"][number];
  stale: boolean;
  confirmedAt: Inventory["confirmedAt"];
  canBackUp: boolean;
}
