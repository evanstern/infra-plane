// Backups on Proxmox VE (spec 030, research R3). Reads storages and vzdump tasks; starts vzdump.
import type {
  BackupCompress,
  HypervisorBackup,
  PrecheckResult,
  TaskRef,
  VmBackupDisk,
  VmRef,
} from "@infra-plane/core";
import { backupDiskFacts, includedDisks, isPhysical } from "./backup-disks.js";
import type { PveClient } from "./client.js";
import { vmPath } from "./snapshots.js";

/** A failed run leaves no volume, so it has no storage (D3 in specs/030-backup-proof). */
export const UNKNOWN_STORAGE = "(unknown)";

const FAILED_TASK_LIMIT = 100;

interface NodeRow {
  node: string;
  status?: string;
}
interface StorageRow {
  storage: string;
  active?: number | boolean;
  enabled?: number | boolean;
  type?: string;
  total?: number;
  avail?: number;
}
interface ContentRow {
  volid: string;
  vmid?: number;
  ctime?: number;
  size?: number;
  verification?: { state?: string };
}
interface TaskRow {
  upid: string;
  id?: string;
  status?: string;
  starttime?: number;
  endtime?: number;
}

const on = (v: number | boolean | undefined): boolean => v !== 0 && v !== false;

const nodeNames = async (client: PveClient): Promise<string[]> => {
  const rows = ((await client.get("/nodes")) ?? []) as NodeRow[];
  return rows.filter((n) => n.status === undefined || n.status === "online").map((n) => n.node);
};

const backupStorageRows = async (client: PveClient, node: string): Promise<StorageRow[]> => {
  const rows = ((await client.get(`/nodes/${encodeURIComponent(node)}/storage`, {
    content: "backup",
    enabled: 1,
  })) ?? []) as StorageRow[];
  return rows.filter((s) => on(s.active) && on(s.enabled));
};

const backupStorages = async (client: PveClient, node: string): Promise<string[]> =>
  (await backupStorageRows(client, node)).map((s) => s.storage);

const verificationOf = (row: ContentRow): HypervisorBackup["verification"] => {
  const state = row.verification?.state;
  return state === "ok" ? "ok" : state === "failed" ? "failed" : null;
};

const toFailedRun = (node: string, t: TaskRow): HypervisorBackup | null => {
  const vmid = Number(t.id);
  const seconds = t.endtime ?? t.starttime;
  if (!Number.isInteger(vmid) || vmid <= 0 || seconds === undefined) return null;
  return {
    id: t.upid,
    vmid,
    node,
    storage: UNKNOWN_STORAGE,
    at: new Date(seconds * 1000),
    outcome: "failed",
    sizeBytes: null,
    verification: null,
  };
};

export const listBackups = async (client: PveClient): Promise<HypervisorBackup[]> => {
  const found = new Map<string, HypervisorBackup>();
  for (const node of await nodeNames(client)) {
    const base = `/nodes/${encodeURIComponent(node)}`;
    for (const storage of await backupStorages(client, node)) {
      const rows = ((await client.get(`${base}/storage/${encodeURIComponent(storage)}/content`, {
        content: "backup",
      })) ?? []) as ContentRow[];
      for (const row of rows) {
        if (found.has(row.volid) || row.vmid === undefined || row.ctime === undefined) continue;
        found.set(row.volid, {
          id: row.volid,
          vmid: row.vmid,
          node,
          storage,
          at: new Date(row.ctime * 1000),
          outcome: "ok",
          sizeBytes: row.size ?? null,
          verification: verificationOf(row),
        });
      }
    }
    const failed = ((await client.get(`${base}/tasks`, {
      typefilter: "vzdump",
      errors: 1,
      limit: FAILED_TASK_LIMIT,
    })) ?? []) as TaskRow[];
    for (const t of failed) {
      const run = toFailedRun(node, t);
      if (run && !found.has(run.id)) found.set(run.id, run);
    }
  }
  return [...found.values()];
};

/**
 * Starts vzdump for one VM and returns its UPID. With a fleecing storage (spec 081 D12) guest
 * writes during the backup go to that local storage first; without one the request is as before.
 * The app never sends `bwlimit`: Proxmox accepts it only with Sys.Modify on `/` (D14).
 */
export const backup = async (
  client: PveClient,
  ref: VmRef,
  opts: { storage: string; mode: "snapshot"; compress: BackupCompress },
  fleecingStorage?: string,
): Promise<TaskRef> =>
  String(
    await client.post(`/nodes/${encodeURIComponent(ref.node)}/vzdump`, {
      vmid: ref.vmid,
      storage: opts.storage,
      mode: opts.mode,
      compress: opts.compress === "none" ? 0 : opts.compress,
      ...(fleecingStorage === undefined
        ? {}
        : { fleecing: `enabled=1,storage=${fleecingStorage}` }),
    }),
  );

/** The disks of a VM as a backup sees them (spec 081 D4). No volume or device path is returned. */
export const backupDisks = async (client: PveClient, ref: VmRef): Promise<VmBackupDisk[]> =>
  backupDiskFacts(((await client.get(`${vmPath(ref)}/config`)) ?? {}) as Record<string, unknown>);

const GIB = 1024 ** 3;
const RESERVE_CAP = 10 * GIB;
const gib = (bytes: number): string => `${(bytes / GIB).toFixed(1)} GiB`;

const no = (reason: string): PrecheckResult => ({ ok: false, reason });

/** Privileges held on one path. An empty or missing answer holds none. */
const heldOn = async (client: PveClient, path: string): Promise<Record<string, unknown>> => {
  const answer = (await client.get("/access/permissions", { path })) as Record<
    string,
    Record<string, unknown> | undefined
  > | null;
  return answer?.[path] ?? {};
};

/**
 * Plan-time checks for a backup (spec 079): storage, rights, physical disks, free space.
 * The first refusal is the answer. A failed read throws; it is never "allowed" (D9).
 */
export const precheckBackup = async (
  client: PveClient,
  ref: VmRef,
  storage: string,
  fleecingStorage?: string,
): Promise<PrecheckResult> => {
  const row = (await backupStorageRows(client, ref.node)).find((s) => s.storage === storage);
  if (row === undefined) return no(`storage "${storage}" is not a backup storage on ${ref.node}`);

  // Spec 081 D13: with fleecing on, its storage must be active on the node (a read of every
  // storage, not only the backup ones).
  if (fleecingStorage !== undefined) {
    const all = ((await client.get(`/nodes/${encodeURIComponent(ref.node)}/storage`)) ??
      []) as StorageRow[];
    const f = all.find((s) => s.storage === fleecingStorage);
    if (f === undefined || !on(f.active) || !on(f.enabled)) {
      return no(`fleecing storage "${fleecingStorage}" is not an active storage on ${ref.node}`);
    }
  }

  const vmScope = `/vms/${ref.vmid}`;
  const storageScope = `/storage/${storage}`;
  const fleecingScope = fleecingStorage === undefined ? null : `/storage/${fleecingStorage}`;
  const missing = [
    ...((await heldOn(client, vmScope))["VM.Backup"] ? [] : [`VM.Backup on ${vmScope}`]),
    ...((await heldOn(client, storageScope))["Datastore.AllocateSpace"]
      ? []
      : [`Datastore.AllocateSpace on ${storageScope}`]),
    ...(fleecingScope === null || (await heldOn(client, fleecingScope))["Datastore.AllocateSpace"]
      ? []
      : [`Datastore.AllocateSpace on ${fleecingScope}`]),
  ];
  if (missing.length > 0) {
    return no(
      `the API token lacks ${missing.join(" and ")}; an administrator must grant ${missing.length > 1 ? "them" : "it"}`,
    );
  }

  const config = ((await client.get(`${vmPath(ref)}/config`)) ?? {}) as Record<string, unknown>;
  const disks = includedDisks(config);
  const physical = disks.filter(isPhysical).map((d) => d.key);
  if (physical.length > 0) {
    return no(
      `VM has a physical disk (${physical.join(", ")}); set backup=0 on the disk to exclude it from the backup`,
    );
  }

  // Unknown is not a refusal (D8): no free space, an unreadable disk size, or a PBS storage.
  if (row.type === "pbs" || row.avail === undefined) return { ok: true };
  if (disks.some((d) => d.sizeBytes === null)) return { ok: true };
  const need = disks.reduce((sum, d) => sum + (d.sizeBytes ?? 0), 0);
  const reserve = Math.min(0.05 * (row.total ?? 0), RESERVE_CAP);
  if (need > row.avail - reserve) {
    return no(
      `backup needs up to ${gib(need)}, but storage "${storage}" has ${gib(row.avail)} free (less a ${gib(reserve)} reserve)`,
    );
  }
  return { ok: true };
};
