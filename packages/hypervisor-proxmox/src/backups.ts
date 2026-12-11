// Backups on Proxmox VE (spec 030, research R3). Reads storages and vzdump tasks; starts vzdump.
import type { HypervisorBackup, PrecheckResult, TaskRef, VmRef } from "@infra-plane/core";
import type { PveClient } from "./client.js";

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

const backupStorages = async (client: PveClient, node: string): Promise<string[]> => {
  const rows = ((await client.get(`/nodes/${encodeURIComponent(node)}/storage`, {
    content: "backup",
    enabled: 1,
  })) ?? []) as StorageRow[];
  return rows.filter((s) => on(s.active) && on(s.enabled)).map((s) => s.storage);
};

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

/** Starts vzdump for one VM and returns its UPID. */
export const backup = async (
  client: PveClient,
  ref: VmRef,
  opts: { storage: string; mode: "snapshot" },
): Promise<TaskRef> =>
  String(
    await client.post(`/nodes/${encodeURIComponent(ref.node)}/vzdump`, {
      vmid: ref.vmid,
      storage: opts.storage,
      mode: opts.mode,
    }),
  );

/** The storage must be an enabled, active backup storage on the VM's node. */
export const precheckBackup = async (
  client: PveClient,
  ref: VmRef,
  storage: string,
): Promise<PrecheckResult> =>
  (await backupStorages(client, ref.node)).includes(storage)
    ? { ok: true }
    : { ok: false, reason: `storage "${storage}" is not a backup storage on ${ref.node}` };
