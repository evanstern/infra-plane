// Host-housekeeping port (ADR-0093, spec 110): the chores of a hypervisor host in neutral nouns,
// pending package updates, physical disk health and firewall state. One port object per configured
// instance; Proxmox is the first adapter, the fake serves the demo. Reads are read-only; the one
// write, `refreshUpdates`, refreshes the host's package lists and installs nothing, and it runs only
// through the write gate. Adapters throw only PortError with codes Unreachable | Forbidden | NotFound
// | Invalid | Unsupported, and never put a credential in a message.
import type { TaskRef, TaskState } from "./hypervisor.js";

export interface HousekeepingCapabilities {
  /** `pendingUpdates` is served; otherwise it throws Unsupported. */
  readonly updates: boolean;
  /** `disks` is served; otherwise it throws Unsupported. */
  readonly disks: boolean;
  /** `firewall` is served; otherwise it throws Unsupported. */
  readonly firewall: boolean;
  /** `refreshUpdates` and `taskStatus` are served; otherwise they throw Unsupported. */
  readonly refreshUpdates: boolean;
}

/** One package the host could upgrade. */
export interface PendingUpdate {
  readonly name: string;
  /** The installed version, or null when the host does not say (a new dependency). */
  readonly currentVersion: string | null;
  readonly newVersion: string;
  /** The package's origin or section names security. */
  readonly security: boolean;
}

export interface PendingUpdates {
  /** Every pending package, sorted by name. */
  readonly packages: readonly PendingUpdate[];
  readonly at: Date;
}

export type SmartState = "passed" | "failed" | "unknown";

export type DiskKind = "ssd" | "nvme" | "hdd" | "usb" | "unknown";

export interface HousekeepingDisk {
  /** The device path as the host names it, for example `/dev/sda`; unique on the node. */
  readonly device: string;
  readonly model: string | null;
  readonly kind: DiskKind;
  readonly sizeBytes: number | null;
  readonly smart: SmartState;
  /** Percent of the rated life used, 0 to 100; null when the host does not say. */
  readonly wearoutPct: number | null;
  readonly at: Date;
}

export interface HousekeepingFirewall {
  /** The datacenter-wide firewall switch; null when the host does not say. */
  readonly cluster: boolean | null;
  /** The node's own firewall switch; null when the host does not say. */
  readonly node: boolean | null;
  readonly at: Date;
}

export interface HostHousekeepingPort {
  /** The instance name from configuration; it contains no `/` (it is part of check ids). */
  readonly instance: string;
  /** "proxmox" | "fake" | later others. */
  readonly kind: string;
  capabilities(): HousekeepingCapabilities;
  /** The names of the nodes the host reports. A `deadline` already past throws Unreachable. */
  listNodes(deadline: Date): Promise<string[]>;
  /** An unknown node throws NotFound. */
  pendingUpdates(node: string, deadline: Date): Promise<PendingUpdates>;
  disks(node: string, deadline: Date): Promise<HousekeepingDisk[]>;
  firewall(node: string, deadline: Date): Promise<HousekeepingFirewall>;
  /**
   * Asks the host to refresh its package lists (an `apt update`); installs nothing. Returns a task
   * the caller follows with `taskStatus`.
   */
  refreshUpdates(node: string): Promise<TaskRef>;
  taskStatus(task: TaskRef): Promise<TaskState>;
}
