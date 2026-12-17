import { createHash } from "node:crypto";
import {
  type ConsoleHandle,
  type ConsoleStream,
  type GuestNic,
  type HvBridge,
  type HvDevice,
  type HvDisk,
  type HvNode,
  type HvStorage,
  type HvTemplate,
  type HypervisorAction,
  type HypervisorBackup,
  type HypervisorBackupJob,
  type HypervisorBackupJobs,
  type HypervisorCapabilities,
  type HypervisorPort,
  type LoadSample,
  type MetricPoint,
  type MetricTimeframe,
  type NodeMetrics,
  type NodeResources,
  type NodeStatus,
  PortError,
  type PrecheckResult,
  type Snapshot,
  type TaskLogPage,
  type TaskRef,
  type TaskState,
  type Vm,
  type VmBackupDisk,
  type VmMetrics,
  type VmRef,
  type VmResources,
  type VmStatus,
} from "@infra-plane/core";

export interface FakeVmSeed {
  vmid: number;
  name: string;
  node: string;
  status: "running" | "stopped";
  /** Guest type. Anything but "qemu" is hidden from the port, like Proxmox containers. */
  kind?: "qemu" | "lxc";
  /** Templates are hidden from the port. */
  template?: boolean;
  lock?: string | null;
  /** shutdown task fails and the VM stays running. */
  ignoresShutdown?: boolean;
  /** false: storage cannot snapshot. Default true. */
  snapshotStorage?: boolean;
  /** true: the configuration blocks memory-state snapshots. */
  memoryBlocked?: boolean;
  cpuCount?: number;
  memoryMax?: number;
  diskMax?: number;
  /** Allocation details for the resource views; defaults derive from the fields above. */
  sockets?: number;
  balloonMiB?: number | null;
  devices?: HvDevice[];
  /** Typical use for the synthetic history, in percent. Default: 10 CPU and 25 memory. */
  usage?: { cpuPct: number; memPct: number };
  /** Spec 076: the template this VM was cloned from (a linked clone, so lineage is known). */
  clonedFrom?: number;
  /** Spec 076: a template whose clones the fake cannot tell (a full-clone source): `clones` is null. */
  lineageUnknown?: boolean;
}

/** A backup (or failed backup run) that exists before the fake starts. */
export interface FakeBackupSeed {
  /** Owner VM. It may be absent from the inventory (an orphaned backup). */
  vmid: number;
  node?: string;
  storage?: string;
  /** How long before the fake was created the backup finished. Default 24. */
  ageHours?: number;
  sizeBytes?: number | null;
  /** "failed" is a run that left no artifact. Default "ok". */
  outcome?: "ok" | "failed";
  verification?: "ok" | "failed" | null;
}

/** A scheduled backup job of the fake (spec 109). It covers the listed VMs. */
export interface FakeBackupJobSeed {
  id: string;
  enabled?: boolean;
  schedule: string;
  storage?: string | null;
  retention?: string | null;
  vmids: number[];
}

export interface FakeSeed {
  nodes: {
    name: string;
    status?: NodeStatus;
    /** Spec 106: allocation and typical use of the node; defaults are a mid-size host. */
    cores?: number;
    memoryMiB?: number;
    diskGiB?: number;
    usage?: { cpuPct: number; memPct: number; diskPct: number };
  }[];
  vms: FakeVmSeed[];
  /** Spec 076: absent, each node offers `local-example` (images) and `backups`. */
  storages?: { node: string; id: string; content: string[] }[];
  /** Spec 076: absent, each node has `vmbr0`. */
  bridges?: { node: string; name: string }[];
  /** Absent: no backups are seeded. */
  backups?: FakeBackupSeed[];
  /**
   * Spec 109. Absent: the fake does not report jobs (`backupJobs` capability false). Present: the
   * jobs, and every listed VM no enabled job covers is reported uncovered.
   */
  backupJobs?: FakeBackupJobSeed[];
}

export type FakeOp =
  | "start"
  | "shutdown"
  | "reboot"
  | "createSnapshot"
  | "rollback"
  | "backup"
  | "resizeDisk"
  | "deleteSnapshot";

export interface FakeOptions {
  seed?: FakeSeed;
  taskDelayMs?: number;
  clock?: () => Date;
}

export interface FakeVmState {
  vmid: number;
  name: string;
  node: string;
  status: VmStatus;
  lock: string | null;
  /** Reboots that ran to the end, so a task case can tell a rebooted VM from an untouched one. */
  reboots: number;
  snapshots: { name: string; description: string; includesMemory: boolean }[];
}

/** The observable state of the fake, as JSON (spec 170 D4): the VMs a listing shows, by id. */
export interface FakeHypervisorSnapshot {
  vms: FakeVmState[];
}

export interface FakeHypervisor extends HypervisorPort {
  /** Marks the adapter as a fake, so a task world accepts it (spec 170 D3). */
  readonly fake: true;
  listTemplates(): Promise<HvTemplate[]>;
  listStorages(): Promise<HvStorage[]>;
  listBridges(): Promise<HvBridge[]>;
  /**
   * Adds a VM out of band, as an IaC apply would (spec 076). `vmid` defaults to the next free id
   * above every existing one. Throws when the id or the name is taken or the node is unknown.
   */
  addVm(seed: Omit<FakeVmSeed, "vmid"> & { vmid?: number }): VmRef;
  vmResources(ref: VmRef): Promise<VmResources>;
  vmMetrics(ref: VmRef, timeframe: MetricTimeframe): Promise<VmMetrics>;
  currentLoad(deadline: Date): Promise<LoadSample[]>;
  nodeResources(node: string): Promise<NodeResources>;
  nodeMetrics(node: string, timeframe: MetricTimeframe): Promise<NodeMetrics>;
  resizeDisk(
    ref: VmRef,
    disk: string,
    newSizeGiB: number,
    opts?: { credential?: { id: string } },
  ): Promise<TaskRef>;
  openConsole(ref: VmRef): Promise<ConsoleHandle>;
  /** Frames the client side sent over consoles of this VM, oldest first. */
  consoleFrames(vmid: number): Uint8Array[];
  /** Console streams currently open. */
  openConsoles(): number;
  setStatus(target: string | number, status: "running" | "stopped"): void;
  setLock(vmid: number, lock: string | null): void;
  /** The next task of this kind fails with the message. */
  failNext(op: FakeOp, message: string): void;
  /** While on, `listBackups` throws `Unreachable`, like a storage that cannot be read. */
  setBackupsUnreachable(on: boolean): void;
  /** Replaces the disks a backup of this VM sees (spec 081); absent: one included disk, scsi0. */
  setBackupDisks(vmid: number, disks: readonly VmBackupDisk[]): void;
  snapshotState(): { nodes: HvNode[]; vms: FakeVmState[] };
  /**
   * The state a task case grades (spec 170 D4): each VM a listing shows, by id, with its power
   * state, lock and snapshots. Templates and containers are not listed.
   */
  snapshot(): FakeHypervisorSnapshot;
  /** The ids of the credentials its write calls were given (spec 115), oldest first. */
  credentialIds(): readonly string[];
}

const GiB = 1024 ** 3;

export const defaultSeed = (): FakeSeed => ({
  nodes: [
    { name: "node-a", status: "online" },
    { name: "node-b", status: "online" },
  ],
  vms: [
    {
      vmid: 9001,
      name: "demo-web",
      node: "node-a",
      status: "running",
      cpuCount: 2,
      memoryMax: 2 * GiB,
      diskMax: 20 * GiB,
      usage: { cpuPct: 20, memPct: 50 },
    },
    {
      vmid: 9002,
      name: "demo-db",
      node: "node-a",
      status: "running",
      cpuCount: 4,
      memoryMax: 8 * GiB,
      diskMax: 100 * GiB,
      // Over-allocated on CPU.
      usage: { cpuPct: 5, memPct: 45 },
    },
    {
      vmid: 9003,
      name: "demo-ci",
      node: "node-b",
      status: "running",
      cpuCount: 4,
      memoryMax: 4 * GiB,
      diskMax: 50 * GiB,
      // Starved of memory, with a passed-through GPU.
      usage: { cpuPct: 35, memPct: 92 },
      devices: [{ id: "hostpci0", kind: "gpu", name: "Example GPU (0000:01:00)" }],
    },
    {
      vmid: 9004,
      name: "demo-off",
      node: "node-b",
      status: "stopped",
      // A linked clone of the demo template (spec 076 C7).
      clonedFrom: 9100,
      cpuCount: 1,
      memoryMax: GiB,
      diskMax: 10 * GiB,
      usage: { cpuPct: 0, memPct: 0 },
    },
    // Hidden entries: listVms must filter these out (R3).
    { vmid: 9100, name: "demo-template", node: "node-a", status: "stopped", template: true },
    { vmid: 9101, name: "demo-container", node: "node-b", status: "running", kind: "lxc" },
  ],
  backups: [
    { vmid: 9001, ageHours: 6, sizeBytes: 4 * GiB, verification: "ok" },
    { vmid: 9001, ageHours: 30, sizeBytes: 4 * GiB, verification: "ok" },
    { vmid: 9002, ageHours: 60, sizeBytes: 12 * GiB, verification: "failed" },
    { vmid: 9003, ageHours: 12, sizeBytes: 8 * GiB, verification: null },
    { vmid: 9003, ageHours: 3, sizeBytes: null, outcome: "failed", verification: null },
    // A backup of a VM that is not in the inventory.
    { vmid: 9999, ageHours: 48, sizeBytes: GiB, verification: null },
  ],
  // Two jobs; demo-off (9004) is in neither, so the demo shows the "Not scheduled" flag.
  backupJobs: [
    {
      id: "demo-nightly",
      schedule: "02:00",
      storage: "backups",
      retention: "keep-daily=7, keep-weekly=4",
      vmids: [9001, 9002],
    },
    {
      id: "demo-weekly",
      schedule: "sun 03:00",
      storage: "backups",
      retention: "keep-last=3",
      vmids: [9003],
    },
  ],
});

const SNAPSHOT_NAME = /^[a-z][a-z0-9_-]+$/i;
const SNAPSHOT_NAME_MAX = 40;

interface FakeSnapshot {
  name: string;
  takenAt: Date;
  description: string;
  includesMemory: boolean;
  parent: string | null;
}

interface FakeVm {
  seed: Required<Pick<FakeVmSeed, "vmid" | "name" | "node">>;
  hidden: boolean;
  status: "running" | "stopped";
  lock: string | null;
  ignoresShutdown: boolean;
  snapshotStorage: boolean;
  memoryBlocked: boolean;
  cpuCount: number;
  memoryMax: number;
  diskMax: number;
  sockets: number;
  balloonMiB: number | null;
  devices: HvDevice[];
  usage: { cpuPct: number; memPct: number };
  template: boolean;
  clonedFrom: number | null;
  lineageUnknown: boolean;
  startedAt: Date | null;
  reboots: number;
  configRev: number;
  snapshots: FakeSnapshot[];
}

const DEFAULT_STORAGE = "backups";

interface FakeTask {
  status: "running" | "ok" | "failed";
  exitMessage: string | null;
  log: string[];
}

export const createFakeHypervisor = (opts: FakeOptions = {}): FakeHypervisor => {
  const clock = opts.clock ?? (() => new Date());
  const delay = opts.taskDelayMs ?? 50;
  const seed = opts.seed ?? defaultSeed();

  const nodes: HvNode[] = seed.nodes.map((n) => ({
    id: `node/${n.name}`,
    name: n.name,
    status: n.status ?? "online",
  }));

  const vms = new Map<number, FakeVm>();
  const buildVm = (s: FakeVmSeed): FakeVm => ({
    seed: { vmid: s.vmid, name: s.name, node: s.node },
    hidden: s.template === true || (s.kind ?? "qemu") !== "qemu",
    status: s.status,
    lock: s.lock ?? null,
    ignoresShutdown: s.ignoresShutdown ?? false,
    snapshotStorage: s.snapshotStorage ?? true,
    memoryBlocked: s.memoryBlocked ?? false,
    cpuCount: s.cpuCount ?? 1,
    memoryMax: s.memoryMax ?? GiB,
    diskMax: s.diskMax ?? 10 * GiB,
    sockets: s.sockets ?? 1,
    balloonMiB: s.balloonMiB ?? null,
    devices: s.devices ?? [],
    usage: s.usage ?? { cpuPct: 10, memPct: 25 },
    template: s.template === true && (s.kind ?? "qemu") === "qemu",
    clonedFrom: s.clonedFrom ?? null,
    lineageUnknown: s.lineageUnknown ?? false,
    startedAt: s.status === "running" ? clock() : null,
    reboots: 0,
    configRev: 0,
    snapshots: [],
  });
  for (const s of seed.vms) vms.set(s.vmid, buildVm(s));

  const tasks = new Map<TaskRef, FakeTask>();
  const failures = new Map<FakeOp, string>();
  let taskSeq = 0;
  const credentialsSeen: string[] = [];
  const note = (o?: { credential?: { id: string } }): void => {
    if (o?.credential) credentialsSeen.push(o.credential.id);
  };
  let backupSeq = 0;
  let backupsUnreachable = false;
  const backupDisksOf = new Map<number, readonly VmBackupDisk[]>();

  const volid = (storage: string, vmid: number, at: Date): string =>
    `${storage}:backup/vzdump-qemu-${vmid}-${at.toISOString().replace(/[-:]/g, "").slice(0, 15)}-${++backupSeq}.vma.zst`;

  const created = clock();
  const backups: HypervisorBackup[] = (seed.backups ?? []).map((b): HypervisorBackup => {
    const storage = b.storage ?? DEFAULT_STORAGE;
    const at = new Date(created.getTime() - (b.ageHours ?? 24) * 3_600_000);
    const outcome = b.outcome ?? "ok";
    const owner = vms.get(b.vmid);
    return {
      id:
        outcome === "failed"
          ? `UPID:fake:failed-${b.vmid}-${++backupSeq}`
          : volid(storage, b.vmid, at),
      vmid: b.vmid,
      node: b.node ?? owner?.seed.node ?? seed.nodes[0]?.name ?? "node-a",
      storage,
      at,
      outcome,
      sizeBytes: b.sizeBytes === undefined ? 0 : b.sizeBytes,
      verification: b.verification ?? null,
    };
  });
  const storages = (): Set<string> => new Set([DEFAULT_STORAGE, ...backups.map((b) => b.storage)]);

  const capabilities: HypervisorCapabilities = {
    power: { start: true, shutdown: true, reboot: true },
    snapshots: { create: true, rollback: true, delete: true, memoryState: true },
    configDigest: true,
    taskLog: true,
    backups: { list: true, create: true },
    resources: true,
    metrics: true,
    resizeDisk: true,
    console: true,
    templates: true,
    storages: true,
    bridges: true,
    backupJobs: seed.backupJobs !== undefined,
    load: true,
    nodeMetrics: true,
    guestNics: true,
  };

  // ---- consoles (spec 062): an in-process duplex speaking a minimal RFB greeting ------------
  const RFB_GREETING = new TextEncoder().encode("RFB 003.008\n");
  interface OpenConsole {
    vmid: number;
    close(reason: string | null): void;
  }
  const consoles = new Set<OpenConsole>();
  const clientFrames = new Map<number, Uint8Array[]>();

  const FRAME_W = 640;
  const FRAME_H = 400;
  /** ServerInit: 640x400, 32 bpp true colour (red 16, green 8, blue 0), and the screen's name. */
  const serverInit = (vmid: number): Uint8Array => {
    const name = new TextEncoder().encode(`fake console of VM ${vmid}`);
    const out = new Uint8Array(24 + name.length);
    const v = new DataView(out.buffer);
    v.setUint16(0, FRAME_W);
    v.setUint16(2, FRAME_H);
    out.set([32, 24, 0, 1], 4);
    v.setUint16(8, 255);
    v.setUint16(10, 255);
    v.setUint16(12, 255);
    out.set([16, 8, 0], 14);
    v.setUint32(20, name.length);
    out.set(name, 24);
    return out;
  };
  /** One raw rectangle covering the screen: a dark terminal with a few rows of "text". */
  const framebufferUpdate = (): Uint8Array => {
    const out = new Uint8Array(16 + FRAME_W * FRAME_H * 4);
    const v = new DataView(out.buffer);
    v.setUint16(2, 1);
    v.setUint16(8, FRAME_W);
    v.setUint16(10, FRAME_H);
    v.setInt32(12, 0);
    for (let y = 0; y < FRAME_H; y++) {
      const row = Math.floor(y / 16);
      const inText = y % 16 >= 4 && y % 16 < 12;
      const textEnd = 40 + ((row * 97) % 400);
      for (let x = 0; x < FRAME_W; x++) {
        const lit = y < 16 ? 1 : inText && x >= 8 && x < textEnd && (x >> 3) % 7 !== 6 ? 2 : 0;
        const [r, g, b] = lit === 1 ? [40, 90, 150] : lit === 2 ? [170, 210, 170] : [14, 20, 28];
        const o = 16 + (y * FRAME_W + x) * 4;
        out[o] = b;
        out[o + 1] = g;
        out[o + 2] = r;
      }
    }
    return out;
  };

  const makeStream = (vmid: number): { stream: ConsoleStream; entry: OpenConsole } => {
    const messageListeners: ((d: Uint8Array) => void)[] = [];
    const closeListeners: ((r: string | null) => void)[] = [];
    const pending: Uint8Array[] = [];
    let closedWith: { reason: string | null } | null = null;
    let sentCount = 0;
    let framed = false;
    const deliver = (data: Uint8Array): void => {
      if (closedWith) return;
      if (messageListeners.length === 0) pending.push(data);
      else for (const l of messageListeners) l(data);
    };
    const entry: OpenConsole = {
      vmid,
      close(reason) {
        if (closedWith) return;
        closedWith = { reason };
        consoles.delete(entry);
        for (const l of closeListeners) l(reason);
      },
    };
    const stream: ConsoleStream = {
      send(data) {
        if (closedWith) return;
        const list = clientFrames.get(vmid) ?? [];
        list.push(new Uint8Array(data));
        clientFrames.set(vmid, list);
        sentCount += 1;
        // The browser-facing RFB handshake the Proxmox adapter also presents (spec 062 D2): the
        // client's version reply gets one security type, None; its choice gets SecurityResult OK.
        if (sentCount === 1) setTimeout(() => deliver(new Uint8Array([1, 1])), 0).unref();
        if (sentCount === 2) setTimeout(() => deliver(new Uint8Array([0, 0, 0, 0])), 0).unref();
        // ClientInit gets a ServerInit, and the first FramebufferUpdateRequest one raw frame, so a
        // real RFB client reaches "connected" and shows a screen (demo and screenshots).
        if (sentCount === 3) setTimeout(() => deliver(serverInit(vmid)), 0).unref();
        if (sentCount > 3 && data[0] === 3 && !framed) {
          framed = true;
          setTimeout(() => deliver(framebufferUpdate()), 0).unref();
        }
      },
      onMessage(listener) {
        messageListeners.push(listener);
        while (pending.length > 0) {
          const d = pending.shift();
          if (d) listener(d);
        }
      },
      onClose(listener) {
        if (closedWith) queueMicrotask(() => listener(closedWith?.reason ?? null));
        else closeListeners.push(listener);
      },
      close() {
        entry.close("closed");
      },
    };
    consoles.add(entry);
    setTimeout(() => deliver(RFB_GREETING.slice()), 0).unref();
    return { stream, entry };
  };

  const diskList = (vm: FakeVm): HvDisk[] => [
    { id: "scsi0", sizeGiB: Math.round(vm.diskMax / GiB), storage: "local-example", bus: "scsi" },
  ];

  const SLOT_MS: Record<MetricTimeframe, { step: number; count: number }> = {
    hour: { step: 60_000, count: 60 },
    day: { step: 30 * 60_000, count: 48 },
    week: { step: 30 * 60_000, count: 336 },
    // Spec 130: 30 days of 30-minute points (Proxmox serves about 30-minute points for a month).
    month: { step: 30 * 60_000, count: 1440 },
  };

  /** Deterministic wave around the VM's typical use: a function of the absolute time slot. */
  const wave = (base: number, slot: number, amp: number, phase: number): number => {
    const v = base + amp * Math.sin(slot / 7 + phase) + (amp / 3) * Math.sin(slot / 2.3 + phase);
    return Math.min(100, Math.max(0, Math.round(v * 10) / 10));
  };

  const findNode = (name: string): (typeof seed.nodes)[number] => {
    const n = seed.nodes.find((x) => x.name === name);
    if (!n) throw new PortError("NotFound", `node '${name}' not found`);
    return n;
  };
  const nodeUsage = (n: (typeof seed.nodes)[number]) =>
    n.usage ?? { cpuPct: 15, memPct: 40, diskPct: 30 };

  const find = (ref: VmRef): FakeVm => {
    const vm = vms.get(ref.vmid);
    if (!vm || vm.hidden || vm.seed.node !== ref.node) {
      throw new PortError("NotFound", `VM ${ref.vmid} not found on ${ref.node}`);
    }
    return vm;
  };

  const lookup = (target: string | number): FakeVm => {
    for (const vm of vms.values()) {
      if (typeof target === "number" ? vm.seed.vmid === target : vm.seed.name === target) return vm;
    }
    throw new PortError("NotFound", `VM ${String(target)} not found`);
  };

  const digest = (vm: FakeVm): string =>
    createHash("sha1")
      .update(
        JSON.stringify({
          name: vm.seed.name,
          cpu: vm.cpuCount,
          memory: vm.memoryMax,
          disk: vm.diskMax,
          rev: vm.configRev,
          snapshots: vm.snapshots.map((s) => s.name),
        }),
      )
      .digest("hex");

  const toVm = (vm: FakeVm, withDigest: boolean): Vm => {
    const now = clock();
    const running = vm.status === "running";
    return {
      ref: { node: vm.seed.node, vmid: vm.seed.vmid },
      name: vm.seed.name,
      status: vm.status,
      lock: vm.lock,
      cpu: { used: running ? 0.05 : 0, count: vm.cpuCount },
      memory: { used: running ? Math.floor(vm.memoryMax / 4) : 0, max: vm.memoryMax },
      // Proxmox reports 0 for QEMU disk usage, so the adapter reports null.
      disk: { used: null, max: vm.diskMax },
      uptimeSec:
        running && vm.startedAt
          ? Math.max(0, Math.floor((now.getTime() - vm.startedAt.getTime()) / 1000))
          : 0,
      configDigest: withDigest ? digest(vm) : null,
      observedAt: now,
    };
  };

  const snapshotNameProblem = (name: string): string | null => {
    if (name.length > SNAPSHOT_NAME_MAX) {
      return `snapshot name exceeds ${SNAPSHOT_NAME_MAX} characters`;
    }
    if (!SNAPSHOT_NAME.test(name)) {
      return "snapshot name must start with a letter and use letters, digits, '-' or '_' (min 2 characters)";
    }
    return null;
  };

  const check = (
    vm: FakeVm,
    action: HypervisorAction,
  ): { code: "Conflict" | "Invalid" | "NotFound"; reason: string } | null => {
    if (vm.lock) return { code: "Conflict", reason: `VM is locked (${vm.lock})` };
    switch (action.kind) {
      case "vm.start":
        return vm.status === "running"
          ? { code: "Conflict", reason: "VM is already running" }
          : null;
      case "vm.shutdown":
      case "vm.reboot":
        return vm.status !== "running" ? { code: "Conflict", reason: "VM is not running" } : null;
      case "snapshot.create": {
        const problem = snapshotNameProblem(action.name);
        if (problem) return { code: "Invalid", reason: problem };
        if (!vm.snapshotStorage) {
          return { code: "Invalid", reason: "storage does not support snapshots" };
        }
        if (action.includeMemory && vm.memoryBlocked) {
          return { code: "Invalid", reason: "VM configuration blocks memory-state snapshots" };
        }
        if (action.includeMemory && vm.status !== "running") {
          return { code: "Invalid", reason: "memory-state snapshot needs a running VM" };
        }
        if (vm.snapshots.some((s) => s.name === action.name)) {
          return { code: "Invalid", reason: `snapshot '${action.name}' already exists` };
        }
        return null;
      }
      case "snapshot.rollback":
        return vm.snapshots.some((s) => s.name === action.name)
          ? null
          : { code: "NotFound", reason: `snapshot '${action.name}' does not exist` };
      case "snapshot.delete":
        if (action.name === "current") {
          return { code: "Invalid", reason: "current is not a snapshot" };
        }
        return vm.snapshots.some((s) => s.name === action.name)
          ? null
          : { code: "NotFound", reason: `snapshot '${action.name}' does not exist` };
      case "vm.backup":
        return storages().has(action.storage)
          ? null
          : { code: "Invalid", reason: `storage '${action.storage}' does not exist` };
    }
  };

  const startTask = (op: FakeOp, effect: () => void, failMessage?: string): TaskRef => {
    const id = `UPID:fake:${++taskSeq}`;
    const task: FakeTask = { status: "running", exitMessage: null, log: ["starting..."] };
    tasks.set(id, task);
    const injected = failures.get(op);
    if (injected !== undefined) failures.delete(op);
    const failure = injected ?? failMessage;
    const finish = (): void => {
      if (failure !== undefined) {
        task.log.push(failure);
        task.exitMessage = failure;
        task.status = "failed";
        return;
      }
      effect();
      task.log.push("TASK OK");
      task.exitMessage = "OK";
      task.status = "ok";
    };
    const timer = setTimeout(
      () => {
        task.log.push("working...");
        const t2 = setTimeout(finish, Math.floor(delay / 2));
        t2.unref();
      },
      Math.ceil(delay / 2),
    );
    timer.unref();
    return id;
  };

  const act = (ref: VmRef, action: HypervisorAction): FakeVm => {
    const vm = find(ref);
    const refusal = check(vm, action);
    if (refusal) {
      // Duplicate snapshot is Conflict at create time; precheck reports it as Invalid.
      const code =
        action.kind === "snapshot.create" && refusal.reason.endsWith("already exists")
          ? "Conflict"
          : refusal.code;
      throw new PortError(code, refusal.reason);
    }
    return vm;
  };

  const setRunning = (vm: FakeVm, running: boolean): void => {
    vm.status = running ? "running" : "stopped";
    vm.startedAt = running ? clock() : null;
    if (!running) {
      for (const c of [...consoles]) if (c.vmid === vm.seed.vmid) c.close("vm-stopped");
    }
  };

  return {
    capabilities: () => capabilities,
    listNodes: async () => nodes.map((n) => ({ ...n })),
    listVms: async () => [...vms.values()].filter((v) => !v.hidden).map((v) => toVm(v, false)),
    getVm: async (ref) => {
      const vm = vms.get(ref.vmid);
      if (!vm || vm.hidden || vm.seed.node !== ref.node) return null;
      return toVm(vm, true);
    },
    listSnapshots: async (ref) => {
      const vm = find(ref);
      return vm.snapshots.map((s): Snapshot => ({ ...s }));
    },
    precheck: async (ref, action): Promise<PrecheckResult> => {
      const refusal = check(find(ref), action);
      return refusal ? { ok: false, reason: refusal.reason } : { ok: true };
    },
    credentialIds: () => [...credentialsSeen],
    start: async (ref, o) => {
      note(o);
      const vm = act(ref, { kind: "vm.start" });
      return startTask("start", () => setRunning(vm, true));
    },
    shutdown: async (ref, o) => {
      note(o);
      const vm = act(ref, { kind: "vm.shutdown" });
      return startTask(
        "shutdown",
        () => setRunning(vm, false),
        vm.ignoresShutdown ? "VM quit/powerdown failed - got timeout" : undefined,
      );
    },
    reboot: async (ref, o) => {
      note(o);
      const vm = act(ref, { kind: "vm.reboot" });
      return startTask("reboot", () => {
        setRunning(vm, true);
        vm.reboots += 1;
      });
    },
    createSnapshot: async (ref, o) => {
      note(o);
      const vm = act(ref, {
        kind: "snapshot.create",
        name: o.name,
        description: o.description,
        includeMemory: o.includeMemory,
      });
      return startTask("createSnapshot", () => {
        vm.snapshots.push({
          name: o.name,
          takenAt: clock(),
          description: o.description,
          includesMemory: o.includeMemory,
          parent: vm.snapshots.at(-1)?.name ?? null,
        });
        vm.configRev++;
      });
    },
    rollback: async (ref, o) => {
      note(o);
      const vm = act(ref, { kind: "snapshot.rollback", name: o.name });
      return startTask("rollback", () => {
        const snap = vm.snapshots.find((s) => s.name === o.name);
        // Memory state resumes running by design; otherwise the VM is left stopped.
        setRunning(vm, snap?.includesMemory === true);
        vm.configRev++;
      });
    },
    deleteSnapshot: async (ref, o) => {
      note(o);
      const vm = act(ref, { kind: "snapshot.delete", name: o.name });
      return startTask("deleteSnapshot", () => {
        const at = vm.snapshots.findIndex((s) => s.name === o.name);
        if (at < 0) return;
        const [gone] = vm.snapshots.splice(at, 1);
        for (const s of vm.snapshots) if (s.parent === o.name) s.parent = gone?.parent ?? null;
        vm.configRev++;
      });
    },
    listBackups: async () => {
      if (backupsUnreachable) throw new PortError("Unreachable", "backup storage is unreachable");
      return backups.map((b): HypervisorBackup => ({ ...b, at: new Date(b.at) }));
    },
    backup: async (ref, o) => {
      note(o);
      const vm = act(ref, {
        kind: "vm.backup",
        storage: o.storage,
        mode: o.mode,
        compress: o.compress,
      });
      return startTask("backup", () => {
        const at = clock();
        const sizeBytes = vm.diskMax;
        backups.push({
          id: volid(o.storage, vm.seed.vmid, at),
          vmid: vm.seed.vmid,
          node: vm.seed.node,
          storage: o.storage,
          at,
          outcome: "ok",
          sizeBytes: Math.floor(sizeBytes / 5),
          verification: null,
          compress: o.compress,
        });
      });
    },
    taskStatus: async (task): Promise<TaskState> => {
      const t = tasks.get(task);
      if (!t) throw new PortError("NotFound", `task ${task} not found`);
      return { status: t.status, exitMessage: t.exitMessage };
    },
    taskLog: async (task, o): Promise<TaskLogPage> => {
      const t = tasks.get(task);
      if (!t) throw new PortError("NotFound", `task ${task} not found`);
      const from = Math.max(0, o.fromLine);
      return {
        lines: t.log.slice(from).map((text, i) => ({ n: from + i, text })),
        nextLine: Math.max(from, t.log.length),
      };
    },
    // Spec 129: each visible VM has one NIC. Its MAC is locally administered and built from the VM
    // id (so the demo discovery fake can mention one), its address is in the documentation range.
    guestNics: async (): Promise<GuestNic[]> =>
      [...vms.values()]
        .filter((v) => !v.hidden && !v.template)
        .sort((a, b) => a.seed.vmid - b.seed.vmid)
        .map((v) => {
          const id = v.seed.vmid;
          const hex = (n: number): string => n.toString(16).padStart(2, "0");
          return {
            node: v.seed.node,
            vmid: id,
            mac: `02:00:00:00:${hex((id >> 8) & 255)}:${hex(id & 255)}`,
            ips: v.status === "running" ? [`198.51.100.${100 + (id % 100)}`] : [],
          };
        }),
    listBackupJobs: async (): Promise<HypervisorBackupJobs> => {
      if (seed.backupJobs === undefined) {
        throw new PortError("Invalid", "this hypervisor does not report backup jobs");
      }
      if (backupsUnreachable) throw new PortError("Unreachable", "backup storage is unreachable");
      const jobs = seed.backupJobs.map(
        (j): HypervisorBackupJob => ({
          id: j.id,
          enabled: j.enabled ?? true,
          schedule: j.schedule,
          storage: j.storage ?? null,
          retention: j.retention ?? null,
          vmids: [...j.vmids],
          selection: "list",
        }),
      );
      const covered = new Set(jobs.filter((j) => j.enabled).flatMap((j) => j.vmids));
      const uncovered = [...vms.values()]
        .filter((v) => !v.hidden && !covered.has(v.seed.vmid))
        .map((v) => v.seed.vmid)
        .sort((a, b) => a - b);
      return { jobs, uncovered };
    },
    backupDisks: async (ref): Promise<readonly VmBackupDisk[]> => {
      const vm = find(ref);
      return (
        backupDisksOf.get(ref.vmid) ?? [
          {
            key: "scsi0",
            sizeBytes: vm.diskMax,
            included: true,
            backupOption: null,
            physical: false,
          },
        ]
      ).map((d) => ({ ...d }));
    },
    setBackupDisks: (vmid, disks) => {
      backupDisksOf.set(
        vmid,
        disks.map((d) => ({ ...d })),
      );
    },
    vmResources: async (ref): Promise<VmResources> => {
      const vm = find(ref);
      return {
        ref: { ...ref },
        cores: vm.cpuCount,
        sockets: vm.sockets,
        memoryMiB: Math.round(vm.memoryMax / (1024 * 1024)),
        balloonMiB: vm.balloonMiB,
        disks: diskList(vm),
        devices: vm.devices.map((d) => ({ ...d })),
        readAt: clock(),
      };
    },
    vmMetrics: async (ref, timeframe): Promise<VmMetrics> => {
      const vm = find(ref);
      const now = clock();
      const { step, count } = SLOT_MS[timeframe];
      const lastSlot = Math.floor(now.getTime() / step);
      const idle = vm.usage.cpuPct === 0 && vm.usage.memPct === 0;
      const points: MetricPoint[] = [];
      for (let i = count - 1; i >= 0; i--) {
        const slot = lastSlot - i;
        const phase = vm.seed.vmid % 11;
        points.push({
          at: new Date(slot * step),
          cpuPct: wave(vm.usage.cpuPct, slot, idle ? 0 : 2, phase),
          memPct: wave(vm.usage.memPct, slot, idle ? 0 : 2, phase + 1),
          diskReadBps: idle ? 0 : Math.round(wave(20, slot, 15, phase) * 1024),
          diskWriteBps: idle ? 0 : Math.round(wave(40, slot, 25, phase + 2) * 1024),
          netInBps: idle ? 0 : Math.round(wave(30, slot, 20, phase + 3) * 1024),
          netOutBps: idle ? 0 : Math.round(wave(15, slot, 10, phase + 4) * 1024),
        });
      }
      return { ref: { ...ref }, timeframe, points, readAt: now };
    },
    currentLoad: async (deadline): Promise<LoadSample[]> => {
      const now = clock();
      if (deadline.getTime() <= now.getTime()) {
        throw new PortError("Unreachable", "hypervisor load read past its deadline");
      }
      const out: LoadSample[] = seed.nodes.map((n) => {
        const online = (n.status ?? "online") === "online";
        const u = nodeUsage(n);
        return {
          entity: `node:${n.name}`,
          name: n.name,
          status: online ? "up" : "down",
          cpuPct: online ? u.cpuPct : null,
          memPct: online ? u.memPct : null,
          diskPct: online ? u.diskPct : null,
          at: now,
        };
      });
      for (const vm of vms.values()) {
        if (vm.hidden) continue;
        const running = vm.status === "running";
        out.push({
          entity: `vm:${vm.seed.vmid}`,
          name: vm.seed.name,
          status: running ? "up" : "down",
          cpuPct: running ? vm.usage.cpuPct : 0,
          memPct: running ? vm.usage.memPct : 0,
          diskPct: running ? 20 + (vm.seed.vmid % 40) : 0,
          at: now,
        });
      }
      return out;
    },
    nodeResources: async (node): Promise<NodeResources> => {
      const n = findNode(node);
      const u = nodeUsage(n);
      const total = (n.diskGiB ?? 100) * GiB;
      return {
        node,
        cores: n.cores ?? 16,
        sockets: 1,
        memoryMiB: n.memoryMiB ?? 64 * 1024,
        diskTotalBytes: total,
        diskUsedBytes: Math.round((total * u.diskPct) / 100),
        uptimeSec: Math.max(0, Math.floor((clock().getTime() - created.getTime()) / 1000)) + 86_400,
        readAt: clock(),
      };
    },
    nodeMetrics: async (node, timeframe): Promise<NodeMetrics> => {
      const n = findNode(node);
      const u = nodeUsage(n);
      const now = clock();
      const { step, count } = SLOT_MS[timeframe];
      const lastSlot = Math.floor(now.getTime() / step);
      const phase = seed.nodes.indexOf(n) + 3;
      const points: MetricPoint[] = [];
      for (let i = count - 1; i >= 0; i--) {
        const slot = lastSlot - i;
        points.push({
          at: new Date(slot * step),
          cpuPct: wave(u.cpuPct, slot, 4, phase),
          memPct: wave(u.memPct, slot, 3, phase + 1),
          diskReadBps: null,
          diskWriteBps: null,
          netInBps: Math.round(wave(60, slot, 30, phase + 3) * 1024),
          netOutBps: Math.round(wave(35, slot, 20, phase + 4) * 1024),
        });
      }
      return { node, timeframe, points, readAt: now };
    },
    resizeDisk: async (ref, disk, newSizeGiB, o): Promise<TaskRef> => {
      note(o);
      const vm = find(ref);
      const current = diskList(vm).find((d) => d.id === disk);
      if (!current) throw new PortError("NotFound", `disk '${disk}' does not exist`);
      if (!Number.isInteger(newSizeGiB) || newSizeGiB <= current.sizeGiB) {
        throw new PortError(
          "Invalid",
          `new size ${newSizeGiB} GiB must be larger than the current ${current.sizeGiB} GiB`,
        );
      }
      if (vm.lock) throw new PortError("Conflict", `VM is locked (${vm.lock})`);
      return startTask("resizeDisk", () => {
        vm.diskMax = newSizeGiB * GiB;
        vm.configRev++;
      });
    },
    openConsole: async (ref): Promise<ConsoleHandle> => {
      const vm = find(ref);
      if (vm.status !== "running") throw new PortError("Conflict", "VM is not running");
      let opened: { stream: ConsoleStream; entry: OpenConsole } | null = null;
      let closed = false;
      return {
        connect: async () => {
          if (closed) throw new PortError("Conflict", "console session is closed");
          if (opened) throw new PortError("Conflict", "console session already connected");
          opened = makeStream(vm.seed.vmid);
          return opened.stream;
        },
        close: async () => {
          closed = true;
          opened?.entry.close("closed");
        },
      };
    },
    consoleFrames: (vmid) => (clientFrames.get(vmid) ?? []).map((f) => f.slice()),
    openConsoles: () => consoles.size,
    setStatus: (target, status) => setRunning(lookup(target), status === "running"),
    setLock: (vmid, lock) => {
      lookup(vmid).lock = lock;
    },
    failNext: (op, message) => {
      failures.set(op, message);
    },
    setBackupsUnreachable: (on) => {
      backupsUnreachable = on;
    },
    async listTemplates() {
      return [...vms.values()]
        .filter((v) => v.template)
        .map(
          (t): HvTemplate => ({
            node: t.seed.node,
            vmid: t.seed.vmid,
            name: t.seed.name,
            clones: t.lineageUnknown
              ? null
              : [...vms.values()]
                  .filter((v) => v.clonedFrom === t.seed.vmid)
                  .map((v) => v.seed.vmid)
                  .sort((a, b) => a - b),
          }),
        );
    },
    async listStorages() {
      if (seed.storages) return seed.storages.map((x) => ({ ...x, content: [...x.content] }));
      return nodes.flatMap((n) => [
        { node: n.name, id: "local-example", content: ["images", "rootdir"] },
        { node: n.name, id: DEFAULT_STORAGE, content: ["backup"] },
      ]);
    },
    async listBridges() {
      if (seed.bridges) return seed.bridges.map((x) => ({ ...x }));
      return nodes.map((n) => ({ node: n.name, name: "vmbr0" }));
    },
    addVm(s) {
      if (!nodes.some((n) => n.name === s.node)) {
        throw new PortError("Invalid", `the fake has no node ${s.node}`);
      }
      const vmid = s.vmid ?? Math.max(0, ...vms.keys()) + 1;
      if (vms.has(vmid)) throw new PortError("Conflict", `VM id ${vmid} is taken`);
      if ([...vms.values()].some((v) => !v.hidden && v.seed.name === s.name)) {
        throw new PortError("Conflict", `a VM named ${s.name} exists (name is taken)`);
      }
      vms.set(vmid, buildVm({ ...s, vmid }));
      return { node: s.node, vmid };
    },
    fake: true as const,
    snapshot: () => ({
      vms: [...vms.values()]
        .filter((v) => !v.hidden)
        .sort((a, b) => a.seed.vmid - b.seed.vmid)
        .map((v) => ({
          vmid: v.seed.vmid,
          name: v.seed.name,
          node: v.seed.node,
          status: v.status,
          lock: v.lock,
          reboots: v.reboots,
          snapshots: v.snapshots.map((s) => ({
            name: s.name,
            description: s.description,
            includesMemory: s.includesMemory,
          })),
        })),
    }),
    snapshotState: () => ({
      nodes: nodes.map((n) => ({ ...n })),
      vms: [...vms.values()].map((v) => ({
        vmid: v.seed.vmid,
        name: v.seed.name,
        node: v.seed.node,
        status: v.status,
        lock: v.lock,
        reboots: v.reboots,
        snapshots: v.snapshots.map((s) => ({
          name: s.name,
          description: s.description,
          includesMemory: s.includesMemory,
        })),
      })),
    }),
  };
};
