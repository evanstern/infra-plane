// Proxmox VE hypervisor adapter (R2). Thin client over the REST API; QEMU VMs only (R3).
import type {
  HvNode,
  HypervisorCapabilities,
  HypervisorPort,
  NodeStatus,
  Vm,
  VmRef,
  VmStatus,
} from "@infra-plane/core";
import { isPortError } from "@infra-plane/core";
import * as actions from "./actions.js";
import * as backups from "./backups.js";
import { createPveClient, type PveClient, type PveClientOptions } from "./client.js";
import * as snapshots from "./snapshots.js";
import * as tasks from "./tasks.js";

export { createPveClient, type PveClient, type PveClientOptions } from "./client.js";
export { taskStatus as pveTaskStatus } from "./tasks.js";

export interface ProxmoxHypervisorOptions extends PveClientOptions {
  readonly clock?: () => Date;
  /** Inject a prepared client instead of building one from the connection options. */
  readonly client?: PveClient;
}

const CAPABILITIES: HypervisorCapabilities = {
  power: { start: true, shutdown: true, reboot: true },
  snapshots: { create: true, rollback: true, delete: true, memoryState: true },
  configDigest: true,
  taskLog: true,
  backups: { list: true, create: true },
};

interface ResourceRow {
  type?: string;
  vmid: number;
  name?: string;
  node: string;
  status?: string;
  cpu?: number;
  maxcpu?: number;
  cpus?: number;
  mem?: number;
  maxmem?: number;
  maxdisk?: number;
  uptime?: number;
  template?: number;
  lock?: string;
  qmpstatus?: string;
}

const vmStatus = (s: string | undefined): VmStatus =>
  s === "running" ? "running" : s === "stopped" ? "stopped" : "unknown";

export const createProxmoxHypervisor = (opts: ProxmoxHypervisorOptions): HypervisorPort => {
  const client = opts.client ?? createPveClient(opts);
  const clock = opts.clock ?? (() => new Date());

  const toVm = (r: ResourceRow, ref: VmRef, configDigest: string | null): Vm => ({
    ref,
    name: r.name ?? `vm-${ref.vmid}`,
    status: vmStatus(r.status),
    lock: r.lock === undefined || r.lock === "" ? null : r.lock,
    cpu: { used: r.cpu ?? 0, count: r.maxcpu ?? r.cpus ?? 0 },
    memory: { used: r.mem ?? 0, max: r.maxmem ?? 0 },
    // R2: QEMU disk usage is not reported by the API.
    disk: { used: null, max: r.maxdisk ?? 0 },
    uptimeSec: r.uptime ?? 0,
    configDigest,
    observedAt: clock(),
  });

  /** Fresh read; throws NotFound when the VM is not on that node. */
  const readVm = async (ref: VmRef, withDigest: boolean): Promise<Vm> => {
    const path = `/nodes/${encodeURIComponent(ref.node)}/qemu/${ref.vmid}`;
    const [row, config] = await Promise.all([
      client.get(`${path}/status/current`) as Promise<ResourceRow>,
      withDigest
        ? (client.get(`${path}/config`) as Promise<{ digest?: string }>)
        : Promise.resolve(null),
    ]);
    const vm = toVm(row, ref, config?.digest ?? null);
    // qmpstatus "paused" while status is "running" means the guest is suspended.
    return row.qmpstatus === "paused" ? { ...vm, status: "paused" } : vm;
  };

  return {
    capabilities: () => CAPABILITIES,

    async listNodes(): Promise<HvNode[]> {
      const rows = ((await client.get("/nodes")) ?? []) as { node: string; status?: string }[];
      return rows.map((n) => ({
        id: n.node,
        name: n.node,
        status: (n.status === "online" || n.status === "offline"
          ? n.status
          : "unknown") satisfies NodeStatus,
      }));
    },

    async listVms(): Promise<Vm[]> {
      const rows = ((await client.get("/cluster/resources", { type: "vm" })) ??
        []) as ResourceRow[];
      return rows
        .filter((r) => r.type === "qemu" && r.template !== 1)
        .map((r) => toVm(r, { node: r.node, vmid: r.vmid }, null));
    },

    async getVm(ref) {
      try {
        return await readVm(ref, true);
      } catch (err) {
        if (isPortError(err, "NotFound")) return null;
        throw err;
      }
    },

    listSnapshots: (ref) => snapshots.listSnapshots(client, ref),

    async precheck(ref, action) {
      const current = await readVm(ref, false);
      return actions.precheck(client, ref, action, current);
    },

    start: (ref) => actions.start(client, ref),
    shutdown: (ref, o) => actions.shutdown(client, ref, o),
    reboot: (ref, o) => actions.reboot(client, ref, o),
    createSnapshot: (ref, o) => snapshots.createSnapshot(client, ref, o),
    rollback: (ref, o) => snapshots.rollback(client, ref, o),
    deleteSnapshot: (ref, o) => snapshots.deleteSnapshot(client, ref, o),
    listBackups: () => backups.listBackups(client),
    backup: (ref, o) => backups.backup(client, ref, o),
    taskStatus: (task) => tasks.taskStatus(client, task),
    taskLog: (task, o) => tasks.taskLog(client, task, o),
  };
};
