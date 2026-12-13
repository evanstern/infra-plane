// Proxmox storage pools as storage-port volumes (spec 108, ADR-0091). Read only: `GET /nodes`,
// `GET /nodes/{node}/storage` and the pool's rrddata. Needs Sys.Audit on /nodes and
// Datastore.Audit on /storage. Errors are the client's PortErrors, already redacted.
import {
  PortError,
  type StorageCapabilities,
  type StorageHistoryPoint,
  type StoragePort,
  type StorageShare,
  type StorageVolume,
  type VolumeStatus,
} from "@infra-plane/core";
import type { PveClient } from "./client.js";

export interface ProxmoxStorageOptions {
  /** The instance name from the storage file; no `/`. */
  readonly instance: string;
  readonly client: PveClient;
  readonly clock?: () => Date;
}

interface NodeRow {
  node: string;
  status?: string;
}
interface StorageRow {
  storage: string;
  active?: number | boolean;
  enabled?: number | boolean;
  shared?: number | boolean;
  total?: number;
  used?: number;
  avail?: number;
}
interface RrdRow {
  time?: number;
  total?: number | null;
  used?: number | null;
}

const CAPABILITIES: StorageCapabilities = {
  volumes: true,
  shares: false,
  quotas: false,
  history: true,
};

const on = (v: number | boolean | undefined): boolean => v !== 0 && v !== false && v !== undefined;
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

export const createProxmoxStorage = (opts: ProxmoxStorageOptions): StoragePort => {
  if (opts.instance === "" || opts.instance.includes("/")) {
    throw new PortError("Invalid", "a storage instance name is not empty and has no slash");
  }
  const { instance, client } = opts;
  const clock = opts.clock ?? (() => new Date());
  const gate = (deadline: Date): void => {
    if (deadline.getTime() <= clock().getTime()) {
      throw new PortError("Unreachable", `${instance} read past its deadline`);
    }
  };
  const onlineNodes = async (): Promise<string[]> => {
    const rows = ((await client.get("/nodes")) ?? []) as NodeRow[];
    return rows.filter((n) => n.status === undefined || n.status === "online").map((n) => n.node);
  };

  return {
    instance,
    kind: "proxmox",
    capabilities: () => CAPABILITIES,

    async listVolumes(deadline): Promise<StorageVolume[]> {
      gate(deadline);
      const found = new Map<string, { row: StorageRow; active: boolean }>();
      for (const node of await onlineNodes()) {
        gate(deadline);
        const rows = ((await client.get(`/nodes/${encodeURIComponent(node)}/storage`)) ??
          []) as StorageRow[];
        for (const row of rows) {
          if (!on(row.enabled) && row.enabled !== undefined) continue;
          const id = on(row.shared) ? row.storage : `${node}/${row.storage}`;
          const active = on(row.active);
          const seen = found.get(id);
          // A shared pool is listed once, from the first node that reports it active.
          if (seen === undefined || (!seen.active && active)) found.set(id, { row, active });
        }
      }
      const at = clock();
      return [...found].map(([id, { row, active }]) => {
        const status: VolumeStatus = active ? "normal" : "unknown";
        return {
          id,
          name: id,
          status,
          totalBytes: num(row.total),
          usedBytes: num(row.used),
          at,
        };
      });
    },

    async listShares(): Promise<StorageShare[]> {
      throw new PortError("Unsupported", `${instance} does not report shares`);
    },

    async volumeHistory(id, days, deadline): Promise<StorageHistoryPoint[]> {
      gate(deadline);
      const slash = id.indexOf("/");
      const node = slash > 0 ? id.slice(0, slash) : ((await onlineNodes())[0] ?? "");
      const storage = slash > 0 ? id.slice(slash + 1) : id;
      if (node === "" || storage === "") return [];
      gate(deadline);
      const rows = ((await client.get(
        `/nodes/${encodeURIComponent(node)}/storage/${encodeURIComponent(storage)}/rrddata`,
        { timeframe: "month", cf: "AVERAGE" },
      )) ?? []) as RrdRow[];
      const since = clock().getTime() - days * 86_400_000;
      const points: StorageHistoryPoint[] = [];
      for (const r of rows) {
        const used = num(r.used);
        const total = num(r.total);
        if (typeof r.time !== "number" || used === null || total === null) continue;
        if (r.time * 1000 < since) continue;
        points.push({ at: new Date(r.time * 1000), usedBytes: used, totalBytes: total });
      }
      return points.sort((a, b) => a.at.getTime() - b.at.getTime());
    },
  };
};
