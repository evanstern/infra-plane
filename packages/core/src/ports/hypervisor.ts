// Hypervisor port — see specs/001-vm-lifecycle/contracts/hypervisor-port.md.
// Adapters throw only PortError with codes Unreachable | NotFound | Forbidden | Conflict | Invalid.
import type { IssuedCredential } from "./credential-broker.js";

/** Spec 107: compression of a VM backup, by hypervisor-neutral name. */
export type BackupCompress = "zstd" | "gzip" | "lzo" | "none";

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
  /** Spec 107: the compression a backup made through the port asked for (the fake records it). */
  readonly compress?: BackupCompress;
}

/**
 * One disk of a VM as a backup sees it (spec 081 D4). It carries no volume and no device path: a
 * path holds a disk's serial number, so only `physical` says that the volume is a device.
 */
export interface VmBackupDisk {
  /** The hypervisor's disk key, for example "scsi1". */
  readonly key: string;
  /** Bytes, or null when the hypervisor reports no readable size. */
  readonly sizeBytes: number | null;
  /** A backup of the VM includes this disk. */
  readonly included: boolean;
  /** The disk's own `backup` option: "off" excludes it, "on" includes it, null when not set. */
  readonly backupOption: "on" | "off" | null;
  /** The volume is a physical device or a raw path. */
  readonly physical: boolean;
}

/** A scheduled backup job in hypervisor terms (spec 109). Guests are vmids. */
export interface HypervisorBackupJob {
  readonly id: string;
  readonly enabled: boolean;
  readonly schedule: string;
  readonly storage: string | null;
  readonly retention: string | null;
  /** The vmids the job covers, resolved from its selection. */
  readonly vmids: readonly number[];
  readonly selection: "all" | "list" | "pool" | "other";
}

export interface HypervisorBackupJobs {
  readonly jobs: readonly HypervisorBackupJob[];
  /** Guests no job covers, as the hypervisor reports them. */
  readonly uncovered: readonly number[];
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
  /**
   * Spec 062 (ADR-0034). Absent reads as false. Each gates one optional method below; calling a
   * method whose capability is false throws `Invalid`.
   */
  readonly resources?: boolean;
  readonly metrics?: boolean;
  readonly resizeDisk?: boolean;
  readonly console?: boolean;
  /**
   * Spec 076 (ADR-0064). Absent reads as false. Each gates one optional read method below; a call
   * whose capability is false throws `Invalid`.
   */
  readonly templates?: boolean;
  readonly storages?: boolean;
  readonly bridges?: boolean;
  /** Spec 109 (ADR-0092). Absent reads as false; gates `listBackupJobs`. */
  readonly backupJobs?: boolean;
  /**
   * Spec 106 (ADR-0090). Absent reads as false. `load` gates `currentLoad`; `nodeMetrics` gates
   * `nodeResources` and `nodeMetrics`. A call whose capability is false throws `Invalid`.
   */
  readonly load?: boolean;
  readonly nodeMetrics?: boolean;
  /** Spec 129 (ADR-0120). Absent reads as false; gates `guestNics`. */
  readonly guestNics?: boolean;
}

/** One network interface of a guest: its MAC, and the addresses the guest agent reports (may be empty). */
export interface GuestNic {
  readonly node: string;
  readonly vmid: number;
  /** Lower-case, colon separated. */
  readonly mac: string;
  readonly ips: readonly string[];
}

/** A VM template (spec 076 C7): a VM the hypervisor marks as a template, with its clones if known. */
export interface HvTemplate {
  readonly node: string;
  readonly vmid: number;
  readonly name: string;
  /** VM ids cloned from it when the hypervisor reports lineage; null when it cannot (R5). */
  readonly clones: readonly number[] | null;
}

/** A storage a node offers, with the kinds of content it holds (for example "images"). */
export interface HvStorage {
  readonly node: string;
  readonly id: string;
  readonly content: readonly string[];
}

/** A network bridge of a node. */
export interface HvBridge {
  readonly node: string;
  readonly name: string;
}

export type HvDeviceKind = "gpu" | "usb" | "other";

export interface HvDisk {
  /** The hypervisor's disk key, for example "scsi0". */
  readonly id: string;
  readonly sizeGiB: number;
  readonly storage: string | null;
  readonly bus: string;
}

export interface HvDevice {
  readonly id: string;
  readonly kind: HvDeviceKind;
  /** The device's name where the hypervisor can say it, else its address. */
  readonly name: string;
}

/** A VM's allocation (spec 062). */
export interface VmResources {
  readonly ref: VmRef;
  readonly cores: number;
  readonly sockets: number;
  readonly memoryMiB: number;
  /** Minimum balloon size; null when ballooning is off. */
  readonly balloonMiB: number | null;
  readonly disks: readonly HvDisk[];
  readonly devices: readonly HvDevice[];
  readonly readAt: Date;
}

/** `month` (spec 130) is the longest RRD window the learned detector reads; the UI offers the first three. */
export type MetricTimeframe = "hour" | "day" | "week" | "month";

export interface MetricPoint {
  readonly at: Date;
  /** Percent of all vCPUs, 0 to 100. */
  readonly cpuPct: number | null;
  /** Percent of allocated memory, 0 to 100. */
  readonly memPct: number | null;
  readonly diskReadBps: number | null;
  readonly diskWriteBps: number | null;
  readonly netInBps: number | null;
  readonly netOutBps: number | null;
}

/** History of one VM, oldest point first. */
export interface VmMetrics {
  readonly ref: VmRef;
  readonly timeframe: MetricTimeframe;
  readonly points: readonly MetricPoint[];
  readonly readAt: Date;
}

export type LoadStatus = "up" | "down" | "paused" | "unknown";

/** Current load of one node or VM (spec 106). Percentages are 0 to 100, or null when unknown. */
export interface LoadSample {
  /** `node:<name>` or `vm:<id>`. */
  readonly entity: string;
  readonly name: string;
  readonly status: LoadStatus;
  readonly cpuPct: number | null;
  readonly memPct: number | null;
  readonly diskPct: number | null;
  readonly at: Date;
}

/** A node's allocation (spec 106). */
export interface NodeResources {
  readonly node: string;
  readonly cores: number;
  readonly sockets: number;
  readonly memoryMiB: number;
  /** Root disk, bytes. `used` is null when the hypervisor does not say. */
  readonly diskTotalBytes: number | null;
  readonly diskUsedBytes: number | null;
  readonly uptimeSec: number;
  readonly readAt: Date;
}

/** History of one node, oldest point first. */
export interface NodeMetrics {
  readonly node: string;
  readonly timeframe: MetricTimeframe;
  readonly points: readonly MetricPoint[];
  readonly readAt: Date;
}

/**
 * A live byte channel to a VM console. The server pipes it to the operator's browser and sees
 * nothing else: no ticket, credential or hypervisor address crosses this interface.
 */
export interface ConsoleStream {
  /** Sends one frame to the VM. */
  send(data: Uint8Array): void;
  /** Frames from the VM, in order. */
  onMessage(listener: (data: Uint8Array) => void): void;
  /** The channel ended, by either side; `reason` is a short code or null. Fires once. */
  onClose(listener: (reason: string | null) => void): void;
  close(): void;
}

/** An opened console session. `connect()` is called once; `close()` ends everything and is idempotent. */
export interface ConsoleHandle {
  connect(): Promise<ConsoleStream>;
  close(): Promise<void>;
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
  | {
      readonly kind: "vm.backup";
      readonly storage: string;
      readonly mode: "snapshot";
      readonly compress: BackupCompress;
    };

export type PrecheckResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

/**
 * Options every write call takes (spec 115): a short-lived credential for this one call. When
 * present the adapter authenticates the call with it instead of its configured token; when absent
 * it behaves exactly as before.
 */
export interface HypervisorWriteOptions {
  readonly credential?: IssuedCredential;
}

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
  start(ref: VmRef, opts?: HypervisorWriteOptions): Promise<TaskRef>;
  /** Graceful only. MUST NOT force-stop (FR-015). */
  shutdown(ref: VmRef, opts: { timeoutSec?: number } & HypervisorWriteOptions): Promise<TaskRef>;
  reboot(ref: VmRef, opts: { timeoutSec?: number } & HypervisorWriteOptions): Promise<TaskRef>;
  createSnapshot(
    ref: VmRef,
    opts: { name: string; description: string; includeMemory: boolean } & HypervisorWriteOptions,
  ): Promise<TaskRef>;
  /** MUST NOT start the VM afterwards; a snapshot with memory state resumes running by design. */
  rollback(ref: VmRef, opts: { name: string } & HypervisorWriteOptions): Promise<TaskRef>;
  /**
   * Deletes one snapshot of the VM (spec 050). The precheck refuses an unknown name, a locked VM
   * and the hypervisor's "current" pseudo-entry; a snapshot the hypervisor will not delete (for
   * example one with children, where it refuses) ends the task failed. Throws Invalid when
   * capabilities().snapshots.delete is false.
   */
  deleteSnapshot(ref: VmRef, opts: { name: string } & HypervisorWriteOptions): Promise<TaskRef>;
  /** Empty when capabilities().backups.list is false. */
  listBackups(): Promise<HypervisorBackup[]>;
  /** Throws Invalid when capabilities().backups.create is false. */
  backup(
    ref: VmRef,
    opts: { storage: string; mode: "snapshot"; compress: BackupCompress } & HypervisorWriteOptions,
  ): Promise<TaskRef>;
  taskStatus(task: TaskRef): Promise<TaskState>;
  taskLog(task: TaskRef, opts: { fromLine: number }): Promise<TaskLogPage>;
  /**
   * Spec 081. The disks of a VM as a backup sees them, in key order; read only. Absent when the
   * adapter cannot say, and the gate then skips the skip-list check.
   */
  backupDisks?(ref: VmRef): Promise<readonly VmBackupDisk[]>;
  /** Spec 109. Present when capabilities().backupJobs; read only. Throws Invalid when it is false. */
  listBackupJobs?(): Promise<HypervisorBackupJobs>;
  /** Present when capabilities().resources. Throws NotFound for a missing VM. */
  vmResources?(ref: VmRef): Promise<VmResources>;
  /** Present when capabilities().metrics. Throws NotFound for a missing VM. */
  vmMetrics?(ref: VmRef, timeframe: MetricTimeframe): Promise<VmMetrics>;
  /**
   * Present when capabilities().resizeDisk. Grow only, to an absolute size: Invalid when the size
   * is not larger than the current one, NotFound for an unknown disk.
   */
  resizeDisk?(
    ref: VmRef,
    disk: string,
    newSizeGiB: number,
    opts?: HypervisorWriteOptions,
  ): Promise<TaskRef>;
  /**
   * Present when capabilities().console. Signs in and prepares a session (Forbidden when the
   * console credential is refused, Conflict when the VM is not running); the handle holds every
   * ticket and credential inside the adapter.
   */
  openConsole?(ref: VmRef): Promise<ConsoleHandle>;
  /** Present when capabilities().load. One sample per node and per VM. A past deadline throws Unreachable. */
  currentLoad?(deadline: Date): Promise<LoadSample[]>;
  /** Present when capabilities().nodeMetrics. Throws NotFound for an unknown node. */
  nodeResources?(node: string): Promise<NodeResources>;
  /** Present when capabilities().nodeMetrics. Throws NotFound for an unknown node. */
  nodeMetrics?(node: string, timeframe: MetricTimeframe): Promise<NodeMetrics>;
  /**
   * Present when capabilities().guestNics (spec 129). Every NIC of every guest (QEMU VMs, templates
   * excluded), read only. Addresses come from the guest agent where it answers, else are empty.
   */
  guestNics?(): Promise<GuestNic[]>;
  /** Present when capabilities().templates. VM templates only; read only. */
  listTemplates?(): Promise<HvTemplate[]>;
  /** Present when capabilities().storages. Read only. */
  listStorages?(): Promise<HvStorage[]>;
  /** Present when capabilities().bridges. Read only. */
  listBridges?(): Promise<HvBridge[]>;
}
