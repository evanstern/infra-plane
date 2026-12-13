// Proxmox VE hypervisor adapter (R2). Thin client over the REST API; QEMU VMs only (R3).
import type {
  ConsoleHandle,
  HvNode,
  HypervisorCapabilities,
  HypervisorPort,
  IssuedCredential,
  NodeStatus,
  Vm,
  VmRef,
  VmStatus,
} from "@infra-plane/core";
import { isPortError, PortError } from "@infra-plane/core";
import * as actions from "./actions.js";
import * as backupJobs from "./backup-jobs.js";
import * as backups from "./backups.js";
import {
  createPveClient,
  createRawPveClient,
  type PveClient,
  type PveClientOptions,
} from "./client.js";
import { type ConsoleCredential, openConsole } from "./console.js";
import * as guestNicsOf from "./guest-nics.js";
import * as load from "./load.js";
import * as pickers from "./pickers.js";
import * as resources from "./resources.js";
import * as snapshots from "./snapshots.js";
import * as tasks from "./tasks.js";

export {
  createPveClient,
  createRawPveClient,
  type PveClient,
  type PveClientOptions,
  type PveFormValue,
} from "./client.js";
export type { ConsoleCredential } from "./console.js";
export {
  createProxmoxHousekeeping,
  type ProxmoxHousekeepingOptions,
  smartStateOf,
  wearoutUsedPct,
} from "./housekeeping.js";
export { createProxmoxStorage, type ProxmoxStorageOptions } from "./storage.js";
export { taskStatus as pveTaskStatus } from "./tasks.js";

export interface ProxmoxHypervisorOptions extends PveClientOptions {
  readonly clock?: () => Date;
  /** Inject a prepared client instead of building one from the connection options. */
  readonly client?: PveClient;
  /**
   * The console-only user (spec 062). Separate from the API token, which the hypervisor refuses on
   * the console routes. Values come from the composition root; absent turns the console off.
   */
  readonly console?: ConsoleCredential;
  /**
   * A local storage for fleecing (spec 081 D12): guest writes during a backup go there first, so
   * a slow backup storage does not stall a running VM. Absent: no fleecing option is sent.
   */
  readonly fleecingStorage?: string;
}

/** A Proxmox storage id: it is spliced into the vzdump `fleecing` option, so it is held strict. */
const STORAGE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

const BASE_CAPABILITIES: HypervisorCapabilities = {
  power: { start: true, shutdown: true, reboot: true },
  snapshots: { create: true, rollback: true, delete: true, memoryState: true },
  configDigest: true,
  taskLog: true,
  backups: { list: true, create: true },
  resources: true,
  metrics: true,
  resizeDisk: true,
  console: false,
  templates: true,
  storages: true,
  bridges: true,
  backupJobs: true,
  load: true,
  nodeMetrics: true,
  guestNics: true,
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
  /**
   * The client of one write call (spec 115): with a credential it is that short-lived token's
   * client, otherwise the configured one. The value is read once, here, and scrubbed from errors.
   */
  const writeClient = (credential: IssuedCredential | undefined): PveClient => {
    if (credential === undefined) return client;
    const value = credential.reveal();
    return createRawPveClient(opts, { Authorization: `PVEAPIToken=${value}` }, [value]);
  };
  if (opts.fleecingStorage !== undefined && !STORAGE_ID.test(opts.fleecingStorage)) {
    throw new Error("fleecingStorage must be a storage id: letters, digits, . - _");
  }
  const capabilities: HypervisorCapabilities = {
    ...BASE_CAPABILITIES,
    console: opts.console !== undefined,
  };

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
    capabilities: () => capabilities,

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
      return actions.precheck(client, ref, action, current, opts.fleecingStorage);
    },

    start: (ref, o) => actions.start(writeClient(o?.credential), ref),
    shutdown: (ref, o) => actions.shutdown(writeClient(o.credential), ref, o),
    reboot: (ref, o) => actions.reboot(writeClient(o.credential), ref, o),
    createSnapshot: (ref, o) => snapshots.createSnapshot(writeClient(o.credential), ref, o),
    rollback: (ref, o) => snapshots.rollback(writeClient(o.credential), ref, o),
    deleteSnapshot: (ref, o) => snapshots.deleteSnapshot(writeClient(o.credential), ref, o),
    listBackups: () => backups.listBackups(client),
    backup: (ref, o) => backups.backup(writeClient(o.credential), ref, o, opts.fleecingStorage),
    taskStatus: (task) => tasks.taskStatus(client, task),
    taskLog: (task, o) => tasks.taskLog(client, task, o),

    backupDisks: (ref) => backups.backupDisks(client, ref),
    listBackupJobs: () => backupJobs.listBackupJobs(client),
    vmResources: (ref) => resources.vmResources(client, ref, clock()),
    vmMetrics: (ref, timeframe) => resources.vmMetrics(client, ref, timeframe, clock()),
    resizeDisk: (ref, disk, newSizeGiB, o) =>
      resources.resizeDisk(writeClient(o?.credential), ref, disk, newSizeGiB),

    currentLoad: (deadline) => load.currentLoad(client, deadline, clock()),
    nodeResources: (node) => load.nodeResources(client, node, clock()),
    nodeMetrics: (node, timeframe) => load.nodeMetrics(client, node, timeframe, clock()),

    guestNics: () => guestNicsOf.guestNics(client),
    listTemplates: () => pickers.listTemplates(client),
    listStorages: () => pickers.listStorages(client),
    listBridges: () => pickers.listBridges(client),

    async openConsole(ref): Promise<ConsoleHandle> {
      if (opts.console === undefined) {
        throw new PortError("Invalid", "the console is not configured for this hypervisor");
      }
      const vm = await readVm(ref, false);
      if (vm.status !== "running") throw new PortError("Conflict", "VM is not running");
      return openConsole(opts, opts.console, ref);
    },
  };
};
