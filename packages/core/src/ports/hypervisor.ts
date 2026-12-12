// Hypervisor port — see specs/001-vm-lifecycle/contracts/hypervisor-port.md.
// Adapters throw only PortError with codes Unreachable | NotFound | Forbidden | Conflict | Invalid.

export interface VmRef {
  readonly node: string;
  readonly vmid: number;
}

export type NodeStatus = "online" | "offline" | "unknown";
export type VmStatus = "running" | "stopped" | "paused" | "unknown";

export interface HvNode {
  readonly id: string;
  readonly name: string;
  readonly status: NodeStatus;
}

export interface Vm {
  readonly ref: VmRef;
  readonly name: string;
  readonly status: VmStatus;
  /** Hypervisor operation lock (for example "backup", "snapshot"); null when unlocked. */
  readonly lock: string | null;
  readonly cpu: { readonly used: number; readonly count: number };
  readonly memory: { readonly used: number; readonly max: number };
  /** Bytes. `used` is null when the adapter cannot report it. */
  readonly disk: { readonly used: number | null; readonly max: number };
  readonly uptimeSec: number;
  /** Config fingerprint; filled by getVm only, and only when capabilities().configDigest. */
  readonly configDigest: string | null;
  readonly observedAt: Date;
}

export interface Snapshot {
  readonly name: string;
  readonly takenAt: Date;
  readonly description: string;
  readonly includesMemory: boolean;
  readonly parent: string | null;
}

export type TaskRef = string;
export type TaskStatus = "running" | "ok" | "failed";

export interface TaskState {
  readonly status: TaskStatus;
  readonly exitMessage: string | null;
}

export interface TaskLogLine {
  readonly n: number;
  readonly text: string;
}

export interface TaskLogPage {
  readonly lines: readonly TaskLogLine[];
  /** Pass back as fromLine to receive only newer lines. */
  readonly nextLine: number;
}

export interface HypervisorBackup {
  /** The hypervisor's volume id. */
  readonly id: string;
  readonly vmid: number;
  readonly node: string;
  readonly storage: string;
  readonly at: Date;
  readonly outcome: "ok" | "failed";
  readonly sizeBytes: number | null;
  readonly verification: "ok" | "failed" | null;
}

export interface HypervisorCapabilities {
  readonly power: { readonly start: boolean; readonly shutdown: boolean; readonly reboot: boolean };
  readonly snapshots: {
    readonly create: boolean;
    readonly rollback: boolean;
    /** Spec 050: `deleteSnapshot` and the `snapshot.delete` precheck. */
    readonly delete: boolean;
    readonly memoryState: boolean;
  };
  readonly configDigest: boolean;
  readonly taskLog: boolean;
  readonly backups: { readonly list: boolean; readonly create: boolean };
}

export type HypervisorAction =
  | { readonly kind: "vm.start" }
  | { readonly kind: "vm.shutdown"; readonly timeoutSec?: number }
  | { readonly kind: "vm.reboot"; readonly timeoutSec?: number }
  | {
      readonly kind: "snapshot.create";
      readonly name: string;
      readonly description: string;
      readonly includeMemory: boolean;
    }
  | { readonly kind: "snapshot.rollback"; readonly name: string }
  | { readonly kind: "snapshot.delete"; readonly name: string }
  | { readonly kind: "vm.backup"; readonly storage: string; readonly mode: "snapshot" };

export type PrecheckResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

export interface HypervisorPort {
  capabilities(): HypervisorCapabilities;
  listNodes(): Promise<HvNode[]>;
  /** QEMU VMs only; templates excluded. */
  listVms(): Promise<Vm[]>;
  /** Fresh read used for drift checks; null when the VM does not exist. */
  getVm(ref: VmRef): Promise<Vm | null>;
  /** Excludes the hypervisor's "current state" pseudo-entry. */
  listSnapshots(ref: VmRef): Promise<Snapshot[]>;
  /** Per-target support check at plan time: lock, storage support, memory-state blockers, name rules. */
  precheck(ref: VmRef, action: HypervisorAction): Promise<PrecheckResult>;
  start(ref: VmRef): Promise<TaskRef>;
  /** Graceful only. MUST NOT force-stop (FR-015). */
  shutdown(ref: VmRef, opts: { timeoutSec?: number }): Promise<TaskRef>;
  reboot(ref: VmRef, opts: { timeoutSec?: number }): Promise<TaskRef>;
  createSnapshot(
    ref: VmRef,
    opts: { name: string; description: string; includeMemory: boolean },
  ): Promise<TaskRef>;
  /** MUST NOT start the VM afterwards; a snapshot with memory state resumes running by design. */
  rollback(ref: VmRef, opts: { name: string }): Promise<TaskRef>;
  /**
   * Deletes one snapshot of the VM (spec 050). The precheck refuses an unknown name, a locked VM
   * and the hypervisor's "current" pseudo-entry; a snapshot the hypervisor will not delete (for
   * example one with children, where it refuses) ends the task failed. Throws Invalid when
   * capabilities().snapshots.delete is false.
   */
  deleteSnapshot(ref: VmRef, opts: { name: string }): Promise<TaskRef>;
  /** Empty when capabilities().backups.list is false. */
  listBackups(): Promise<HypervisorBackup[]>;
  /** Throws Invalid when capabilities().backups.create is false. */
  backup(ref: VmRef, opts: { storage: string; mode: "snapshot" }): Promise<TaskRef>;
  taskStatus(task: TaskRef): Promise<TaskState>;
  taskLog(task: TaskRef, opts: { fromLine: number }): Promise<TaskLogPage>;
}
