import type { ForecastDetail, StackSummary } from "@infra-plane/contracts";
import type { Inventory } from "~/lib/api";
import type { PillSpec } from "~/lib/runtime";

/** One stack of a host that runs on the VM (spec 044), with its top flag. */
export interface VmStackRow extends StackSummary {
  host: string;
  reachable: boolean;
  flag: PillSpec | null;
}

/** What the VM layout route hands its tab routes through the outlet context. */
export interface VmLayoutData {
  vm: Inventory["vms"][number];
  stale: boolean;
  confirmedAt: Inventory["confirmedAt"];
  canBackUp: boolean;
  stacks: VmStackRow[];
  /** An agent runtime is configured, so "Check this VM" can start a run (spec 052). */
  hasAgentRuntime: boolean;
  /** The hypervisor adapter offers a console (spec 062): the header shows "Console". */
  canConsole: boolean;
  /** The disk's capacity forecast where samples exist (spec 060); null otherwise. */
  diskForecast: ForecastDetail | null;
}
