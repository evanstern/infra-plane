// Scheduled backup jobs on Proxmox VE (spec 109, ADR-0092). Read only. Needs Sys.Audit on `/` for
// the job list and the uncovered guests, and Pool.Audit for a job that selects a pool.
import type { HypervisorBackupJob, HypervisorBackupJobs } from "@infra-plane/core";
import type { PveClient } from "./client.js";

interface JobRow {
  id?: string;
  enabled?: number | boolean;
  schedule?: string;
  starttime?: string;
  dow?: string;
  storage?: string;
  all?: number | boolean;
  exclude?: string;
  vmid?: string | number;
  pool?: string;
  node?: string;
  "prune-backups"?: string;
  maxfiles?: number | string;
}
interface GuestRow {
  type?: string;
  vmid?: number;
  node?: string;
}
interface PoolAnswer {
  members?: GuestRow[];
}

const idList = (text: string | number | undefined): number[] =>
  String(text ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);

/** "keep-daily=7,keep-weekly=4" reads "keep-daily=7, keep-weekly=4"; the legacy maxfiles is keep-last. */
const retentionOf = (row: JobRow): string | null => {
  const prune = row["prune-backups"];
  if (typeof prune === "string" && prune.trim() !== "") {
    return prune
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s !== "")
      .join(", ");
  }
  const files = Number(row.maxfiles);
  return Number.isInteger(files) && files > 0 ? `keep-last=${files}` : null;
};

const scheduleOf = (row: JobRow): string => {
  if (row.schedule !== undefined && row.schedule !== "") return row.schedule;
  // Legacy jobs carry a day of week and a start time instead of a calendar event.
  const legacy = [row.dow, row.starttime].filter((s) => s !== undefined && s !== "").join(" ");
  return legacy === "" ? "(no schedule)" : legacy;
};

export const listBackupJobs = async (client: PveClient): Promise<HypervisorBackupJobs> => {
  const rows = ((await client.get("/cluster/backup")) ?? []) as JobRow[];
  const guests = ((await client.get("/cluster/resources", { type: "vm" })) ?? []) as GuestRow[];
  const qemu = guests.filter((g) => g.type === "qemu" && g.vmid !== undefined);
  const nodeOf = new Map(qemu.map((g) => [g.vmid as number, g.node]));
  const poolCache = new Map<string, number[]>();

  const poolMembers = async (pool: string): Promise<number[]> => {
    const hit = poolCache.get(pool);
    if (hit) return hit;
    const answer = (await client.get(`/pools/${encodeURIComponent(pool)}`)) as PoolAnswer | null;
    const ids = (answer?.members ?? [])
      .filter((m) => m.type === "qemu" && m.vmid !== undefined)
      .map((m) => m.vmid as number);
    poolCache.set(pool, ids);
    return ids;
  };

  const jobs: HypervisorBackupJob[] = [];
  for (const row of rows) {
    if (row.id === undefined || row.id === "") continue;
    let selection: HypervisorBackupJob["selection"] = "other";
    let vmids: number[] = [];
    if (row.all === 1 || row.all === true) {
      selection = "all";
      const excluded = new Set(idList(row.exclude));
      vmids = qemu.map((g) => g.vmid as number).filter((v) => !excluded.has(v));
    } else if (row.pool !== undefined && row.pool !== "") {
      selection = "pool";
      vmids = await poolMembers(row.pool);
    } else if (row.vmid !== undefined && String(row.vmid) !== "") {
      selection = "list";
      vmids = idList(row.vmid);
    }
    // A job limited to a node covers only the guests on it; a vmid the cluster does not list
    // stays out of a node-limited job because its node is unknown.
    const limit = row.node;
    if (limit !== undefined && limit !== "") vmids = vmids.filter((v) => nodeOf.get(v) === limit);
    jobs.push({
      id: row.id,
      enabled: row.enabled !== 0 && row.enabled !== false,
      schedule: scheduleOf(row),
      storage: row.storage !== undefined && row.storage !== "" ? row.storage : null,
      retention: retentionOf(row),
      vmids: [...new Set(vmids)].sort((a, b) => a - b),
      selection,
    });
  }

  const loose = ((await client.get("/cluster/backup-info/not-backed-up")) ?? []) as GuestRow[];
  const uncovered = loose
    .filter((g) => g.type === "qemu" && g.vmid !== undefined)
    .map((g) => g.vmid as number)
    .sort((a, b) => a - b);
  return { jobs, uncovered };
};
