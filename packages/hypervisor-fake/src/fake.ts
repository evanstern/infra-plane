import { createHash } from "node:crypto";
import {
  type HvNode,
  type HypervisorAction,
  type HypervisorBackup,
  type HypervisorCapabilities,
  type HypervisorPort,
  type NodeStatus,
  PortError,
  type PrecheckResult,
  type Snapshot,
  type TaskLogPage,
  type TaskRef,
  type TaskState,
  type Vm,
  type VmRef,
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

export interface FakeSeed {
  nodes: { name: string; status?: NodeStatus }[];
  vms: FakeVmSeed[];
  /** Absent: no backups are seeded. */
  backups?: FakeBackupSeed[];
}

export type FakeOp =
  | "start"
  | "shutdown"
  | "reboot"
  | "createSnapshot"
  | "rollback"
  | "deleteSnapshot"
  | "backup";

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
  snapshots: { name: string; description: string; includesMemory: boolean }[];
}

export interface FakeHypervisor extends HypervisorPort {
  setStatus(target: string | number, status: "running" | "stopped"): void;
  setLock(vmid: number, lock: string | null): void;
  /** The next task of this kind fails with the message. */
  failNext(op: FakeOp, message: string): void;
  /** While on, `listBackups` throws `Unreachable`, like a storage that cannot be read. */
  setBackupsUnreachable(on: boolean): void;
  snapshotState(): { nodes: HvNode[]; vms: FakeVmState[] };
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
    },
    {
      vmid: 9002,
      name: "demo-db",
      node: "node-a",
      status: "running",
      cpuCount: 4,
      memoryMax: 8 * GiB,
      diskMax: 100 * GiB,
    },
    {
      vmid: 9003,
      name: "demo-ci",
      node: "node-b",
      status: "running",
      cpuCount: 4,
      memoryMax: 4 * GiB,
      diskMax: 50 * GiB,
    },
    {
      vmid: 9004,
      name: "demo-off",
      node: "node-b",
      status: "stopped",
      cpuCount: 1,
      memoryMax: GiB,
      diskMax: 10 * GiB,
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
  startedAt: Date | null;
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
  for (const s of seed.vms) {
    vms.set(s.vmid, {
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
      startedAt: s.status === "running" ? clock() : null,
      configRev: 0,
      snapshots: [],
    });
  }

  const tasks = new Map<TaskRef, FakeTask>();
  const failures = new Map<FakeOp, string>();
  let taskSeq = 0;
  let backupSeq = 0;
  let backupsUnreachable = false;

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
  };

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
    start: async (ref) => {
      const vm = act(ref, { kind: "vm.start" });
      return startTask("start", () => setRunning(vm, true));
    },
    shutdown: async (ref) => {
      const vm = act(ref, { kind: "vm.shutdown" });
      return startTask(
        "shutdown",
        () => setRunning(vm, false),
        vm.ignoresShutdown ? "VM quit/powerdown failed - got timeout" : undefined,
      );
    },
    reboot: async (ref) => {
      const vm = act(ref, { kind: "vm.reboot" });
      return startTask("reboot", () => setRunning(vm, true));
    },
    createSnapshot: async (ref, o) => {
      const vm = act(ref, { kind: "snapshot.create", ...o });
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
      const vm = act(ref, { kind: "snapshot.rollback", name: o.name });
      return startTask("rollback", () => {
        const snap = vm.snapshots.find((s) => s.name === o.name);
        // Memory state resumes running by design; otherwise the VM is left stopped.
        setRunning(vm, snap?.includesMemory === true);
        vm.configRev++;
      });
    },
    deleteSnapshot: async (ref, o) => {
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
      const vm = act(ref, { kind: "vm.backup", ...o });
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
    snapshotState: () => ({
      nodes: nodes.map((n) => ({ ...n })),
      vms: [...vms.values()].map((v) => ({
        vmid: v.seed.vmid,
        name: v.seed.name,
        node: v.seed.node,
        status: v.status,
        lock: v.lock,
        snapshots: v.snapshots.map((s) => ({
          name: s.name,
          description: s.description,
          includesMemory: s.includesMemory,
        })),
      })),
    }),
  };
};
