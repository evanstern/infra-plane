// In-test HypervisorPort stub: scriptable tasks and action failures, mutable VMs.
// Core tests cannot import an adapter package, so the gate tests run against this.
import { PortError, type PortErrorCode } from "../../src/ports/errors.js";
import type {
  ConsoleHandle,
  HvBridge,
  HvNode,
  HvStorage,
  HvTemplate,
  HypervisorAction,
  HypervisorBackup,
  HypervisorCapabilities,
  HypervisorPort,
  MetricPoint,
  MetricTimeframe,
  NodeMetrics,
  NodeResources,
  PrecheckResult,
  Snapshot,
  TaskLogPage,
  TaskState,
  Vm,
  VmBackupDisk,
  VmMetrics,
  VmRef,
  VmResources,
} from "../../src/ports/hypervisor.js";

export type ActionName =
  | "start"
  | "shutdown"
  | "reboot"
  | "createSnapshot"
  | "rollback"
  | "backup"
  | "resizeDisk"
  | "deleteSnapshot";

export interface TaskScript {
  /** taskStatus answers "running" this many times before the final answer. Default 0. */
  runs?: number;
  /** Final answer. Default "ok". */
  final?: "ok" | "failed";
  message?: string | null;
  /** taskStatus throws Unreachable this many times first. */
  errors?: number;
  /** Never finishes. */
  never?: boolean;
}

export interface StubCall {
  readonly action: ActionName;
  readonly ref: VmRef;
  readonly args: unknown;
}

export interface StubHypervisor extends HypervisorPort {
  readonly calls: StubCall[];
  readonly vms: Map<number, Vm>;
  readonly snapshots: Map<number, Snapshot[]>;
  /** What listBackups returns. */
  backupList: HypervisorBackup[];
  caps: HypervisorCapabilities;
  /** Overrides precheck; default is ok. */
  precheckResult: (ref: VmRef, action: HypervisorAction) => PrecheckResult;
  patchVm(
    vmid: number,
    patch: Partial<Pick<Vm, "status" | "lock" | "name" | "configDigest">>,
  ): void;
  removeVm(vmid: number): void;
  addSnapshot(
    vmid: number,
    name: string,
    includesMemory?: boolean,
    extra?: { description?: string; takenAt?: Date },
  ): void;
  /** Script for the next task created by an action call (FIFO). */
  script(...scripts: TaskScript[]): void;
  /** The next call of this action throws. */
  failAction(action: ActionName, error: Error): void;
  /** While held, every task stays running. Returns the release function. */
  hold(): () => void;
  /** Spec 081: the disks of a VM as a backup sees them, served by `backupDisks`; default none. */
  readonly backupDiskFacts: Map<number, readonly VmBackupDisk[]>;
  /** Spec 062: allocation per VM, served by `vmResources` (enable with caps.resources). */
  readonly resources: Map<number, VmResources>;
  /** Spec 062: metric points per VM and timeframe, served by `vmMetrics` (caps.metrics). */
  readonly metrics: Map<string, readonly MetricPoint[]>;
  setMetrics(vmid: number, timeframe: MetricTimeframe, points: readonly MetricPoint[]): void;
  /** Spec 106: allocation per node, served by `nodeResources` (caps.nodeMetrics). */
  readonly nodeResourceFacts: Map<string, NodeResources>;
  /** Spec 106: metric points per node and timeframe, served by `nodeMetrics` (caps.nodeMetrics). */
  readonly nodeMetricPoints: Map<string, readonly MetricPoint[]>;
  /** What the next resizeDisk call returns as its task ref instead of a scripted task id. */
  resizeRef: string | null;
  /** What `openConsole` answers (caps.console); set by a test. */
  consoleOpener: ((ref: VmRef) => Promise<ConsoleHandle>) | null;
  /** Spec 076: what listNodes, listTemplates, listStorages and listBridges answer (caps.templates...). */
  nodeList: HvNode[];
  templateList: HvTemplate[];
  storageList: HvStorage[];
  bridgeList: HvBridge[];
}

const mkVm = (vmid: number, name: string, status: Vm["status"]): Vm => ({
  ref: { node: "node-a", vmid },
  name,
  status,
  lock: null,
  cpu: { used: 0, count: 1 },
  memory: { used: 0, max: 1 },
  disk: { used: null, max: 1 },
  uptimeSec: 0,
  configDigest: `digest-${vmid}`,
  observedAt: new Date(0),
});

export const createStubHypervisor = (): StubHypervisor => {
  const vms = new Map<number, Vm>([
    [101, mkVm(101, "web", "running")],
    [102, mkVm(102, "db", "stopped")],
  ]);
  const snapshots = new Map<number, Snapshot[]>();
  const calls: StubCall[] = [];
  const queue: TaskScript[] = [];
  const failures = new Map<ActionName, Error>();
  const tasks = new Map<string, TaskScript & { polls: number; errs: number }>();
  let held = false;
  let seq = 0;

  const action =
    <A>(name: ActionName) =>
    async (ref: VmRef, args?: A): Promise<string> => {
      calls.push({ action: name, ref, args });
      const err = failures.get(name);
      if (err) {
        failures.delete(name);
        throw err;
      }
      const id = `task-${++seq}`;
      const s = queue.shift() ?? {};
      tasks.set(id, { ...s, polls: s.runs ?? 0, errs: s.errors ?? 0 });
      return id;
    };

  const stub: StubHypervisor = {
    calls,
    vms,
    snapshots,
    backupDiskFacts: new Map<number, readonly VmBackupDisk[]>(),
    backupDisks: async (ref) => [...(stub.backupDiskFacts.get(ref.vmid) ?? [])],
    resources: new Map<number, VmResources>(),
    metrics: new Map<string, readonly MetricPoint[]>(),
    setMetrics: (vmid, timeframe, points) => {
      stub.metrics.set(`${vmid}:${timeframe}`, points);
    },
    nodeResourceFacts: new Map<string, NodeResources>(),
    nodeMetricPoints: new Map<string, readonly MetricPoint[]>(),
    nodeResources: async (node) => {
      const r = stub.nodeResourceFacts.get(node);
      if (!r) throw new PortError("NotFound", `no node ${node}`);
      return r;
    },
    nodeMetrics: async (node, timeframe): Promise<NodeMetrics> => {
      if (!stub.nodeResourceFacts.has(node)) throw new PortError("NotFound", `no node ${node}`);
      return {
        node,
        timeframe,
        points: stub.nodeMetricPoints.get(`${node}:${timeframe}`) ?? [],
        readAt: new Date(0),
      };
    },
    resizeRef: null,
    consoleOpener: null,
    nodeList: [],
    templateList: [],
    storageList: [],
    bridgeList: [],
    listTemplates: async () => [...stub.templateList],
    listStorages: async () => [...stub.storageList],
    listBridges: async () => [...stub.bridgeList],
    backupList: [],
    caps: {
      power: { start: true, shutdown: true, reboot: true },
      snapshots: { create: true, rollback: true, delete: true, memoryState: true },
      configDigest: true,
      taskLog: true,
      backups: { list: false, create: false },
    },
    precheckResult: () => ({ ok: true }),
    capabilities: () => stub.caps,
    listNodes: async () => [...stub.nodeList],
    listVms: async () => [...vms.values()].map((v) => ({ ...v, configDigest: null })),
    getVm: async (ref) => {
      const v = vms.get(ref.vmid);
      return v && v.ref.node === ref.node ? { ...v } : null;
    },
    listSnapshots: async (ref) => [...(snapshots.get(ref.vmid) ?? [])],
    precheck: async (ref, a) => stub.precheckResult(ref, a),
    start: action("start"),
    shutdown: action("shutdown"),
    reboot: action("reboot"),
    createSnapshot: action("createSnapshot"),
    rollback: action("rollback"),
    vmResources: async (ref) => {
      const r = stub.resources.get(ref.vmid);
      if (!r) throw new PortError("NotFound", `no VM ${ref.vmid}`);
      return r;
    },
    vmMetrics: async (ref, timeframe): Promise<VmMetrics> => ({
      ref,
      timeframe,
      points: stub.metrics.get(`${ref.vmid}:${timeframe}`) ?? [],
      readAt: new Date(0),
    }),
    resizeDisk: async (ref, disk, newSizeGiB, o) => {
      const withCredential = o?.credential ? { credential: o.credential } : {};
      if (stub.resizeRef === null)
        return action<{ disk: string; newSizeGiB: number }>("resizeDisk")(ref, {
          disk,
          newSizeGiB,
          ...withCredential,
        });
      calls.push({ action: "resizeDisk", ref, args: { disk, newSizeGiB, ...withCredential } });
      const err = failures.get("resizeDisk");
      if (err) {
        failures.delete("resizeDisk");
        throw err;
      }
      return stub.resizeRef;
    },
    openConsole: async (ref) => {
      if (!stub.consoleOpener) throw new PortError("Unsupported", "no console");
      return stub.consoleOpener(ref);
    },
    deleteSnapshot: async (ref, o) => {
      const task = await action<{ name: string }>("deleteSnapshot")(ref, o);
      // The stub applies the delete when the call is accepted, so drift tests see it gone.
      snapshots.set(
        ref.vmid,
        (snapshots.get(ref.vmid) ?? []).filter((s) => s.name !== o.name),
      );
      return task;
    },
    listBackups: async () => [...stub.backupList],
    backup: action("backup"),
    taskStatus: async (task): Promise<TaskState> => {
      // The adapter's synthetic ref for a resize the hypervisor answered synchronously (D3).
      if (task.startsWith("RESIZED:")) return { status: "ok", exitMessage: null };
      const t = tasks.get(task);
      if (!t) throw new PortError("NotFound", `no task ${task}`);
      if (t.errs > 0) {
        t.errs--;
        throw new PortError("Unreachable", "status read failed");
      }
      if (held || t.never) return { status: "running", exitMessage: null };
      if (t.polls > 0) {
        t.polls--;
        return { status: "running", exitMessage: null };
      }
      const failed = t.final === "failed";
      return {
        status: failed ? "failed" : "ok",
        exitMessage: t.message ?? (failed ? "boom" : "OK"),
      };
    },
    taskLog: async (): Promise<TaskLogPage> => ({ lines: [], nextLine: 0 }),
    patchVm: (vmid, patch) => {
      const v = vms.get(vmid);
      if (!v) throw new Error(`no stub vm ${vmid}`);
      vms.set(vmid, { ...v, ...patch });
    },
    removeVm: (vmid) => {
      vms.delete(vmid);
    },
    addSnapshot: (vmid, name, includesMemory = false, extra = {}) => {
      const list = snapshots.get(vmid) ?? [];
      list.push({
        name,
        takenAt: extra.takenAt ?? new Date(0),
        description: extra.description ?? "",
        includesMemory,
        parent: null,
      });
      snapshots.set(vmid, list);
    },
    script: (...s) => {
      queue.push(...s);
    },
    failAction: (name, error) => {
      failures.set(name, error);
    },
    hold: () => {
      held = true;
      return () => {
        held = false;
      };
    },
  };
  return stub;
};

export const portError = (code: PortErrorCode, message: string = code): PortError =>
  new PortError(code, message);
