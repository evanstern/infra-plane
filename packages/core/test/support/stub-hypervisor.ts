// In-test HypervisorPort stub: scriptable tasks and action failures, mutable VMs.
// Core tests cannot import an adapter package, so the gate tests run against this.
import { PortError, type PortErrorCode } from "../../src/ports/errors.js";
import type {
  HypervisorAction,
  HypervisorBackup,
  HypervisorCapabilities,
  HypervisorPort,
  PrecheckResult,
  Snapshot,
  TaskLogPage,
  TaskState,
  Vm,
  VmRef,
} from "../../src/ports/hypervisor.js";

export type ActionName =
  | "start"
  | "shutdown"
  | "reboot"
  | "createSnapshot"
  | "rollback"
  | "deleteSnapshot"
  | "backup";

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
    listNodes: async () => [],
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
