// Current load and node history over the PVE API (spec 106, ADR-0090).
import {
  type LoadSample,
  type LoadStatus,
  type MetricPoint,
  type MetricTimeframe,
  type NodeMetrics,
  type NodeResources,
  PortError,
} from "@infra-plane/core";
import type { PveClient } from "./client.js";

const MIB = 1024 ** 2;

interface ClusterRow {
  type?: string;
  vmid?: number;
  name?: string;
  node?: string;
  status?: string;
  template?: number;
  cpu?: number | null;
  mem?: number | null;
  maxmem?: number | null;
  disk?: number | null;
  maxdisk?: number | null;
}

const finite = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const clamp = (v: number): number => Math.min(100, Math.max(0, v));
const ratio = (used: number | null, max: number | null): number | null =>
  used === null || max === null || max <= 0 ? null : clamp((used / max) * 100);

const statusOf = (type: string, status: string | undefined): LoadStatus => {
  if (type === "node")
    return status === "online" ? "up" : status === "offline" ? "down" : "unknown";
  return status === "running"
    ? "up"
    : status === "stopped"
      ? "down"
      : status === "paused"
        ? "paused"
        : "unknown";
};

/** One call: every node and QEMU VM. Templates and containers are left out. */
export const currentLoad = async (
  client: PveClient,
  deadline: Date,
  now: Date,
): Promise<LoadSample[]> => {
  if (deadline.getTime() <= Date.now()) {
    throw new PortError("Unreachable", "hypervisor load read past its deadline");
  }
  const rows = ((await client.get("/cluster/resources")) ?? []) as ClusterRow[];
  const out: LoadSample[] = [];
  for (const r of rows) {
    if (r.type === "node" && typeof r.node === "string") {
      out.push({
        entity: `node:${r.node}`,
        name: r.node,
        status: statusOf("node", r.status),
        cpuPct: finite(r.cpu) === null ? null : clamp((r.cpu as number) * 100),
        memPct: ratio(finite(r.mem), finite(r.maxmem)),
        diskPct: ratio(finite(r.disk), finite(r.maxdisk)),
        at: now,
      });
    } else if (r.type === "qemu" && r.template !== 1 && typeof r.vmid === "number") {
      const running = r.status === "running";
      const disk = finite(r.disk);
      out.push({
        entity: `vm:${r.vmid}`,
        name: r.name ?? `vm-${r.vmid}`,
        status: statusOf("qemu", r.status),
        cpuPct: finite(r.cpu) === null ? null : clamp((r.cpu as number) * 100),
        memPct: ratio(finite(r.mem), finite(r.maxmem)),
        // PVE reports 0 for a running VM it cannot read (no guest agent).
        diskPct: running && disk === 0 ? null : ratio(disk, finite(r.maxdisk)),
        at: now,
      });
    }
  }
  return out;
};

interface NodeStatusBody {
  cpuinfo?: { cpus?: number; sockets?: number; cores?: number };
  memory?: { total?: number };
  rootfs?: { total?: number; used?: number };
  uptime?: number;
}

const nodePath = (node: string): string => `/nodes/${encodeURIComponent(node)}`;

export const nodeResources = async (
  client: PveClient,
  node: string,
  now: Date,
): Promise<NodeResources> => {
  const body = (await client.get(`${nodePath(node)}/status`)) as NodeStatusBody | null;
  const info = body?.cpuinfo ?? {};
  const sockets = finite(info.sockets) ?? 1;
  const cores = finite(info.cpus) ?? (finite(info.cores) ?? 1) * sockets;
  return {
    node,
    cores,
    sockets,
    memoryMiB: Math.round((finite(body?.memory?.total) ?? 0) / MIB),
    diskTotalBytes: finite(body?.rootfs?.total),
    diskUsedBytes: finite(body?.rootfs?.used),
    uptimeSec: finite(body?.uptime) ?? 0,
    readAt: now,
  };
};

interface NodeRrdRow {
  time?: number;
  cpu?: number | null;
  memused?: number | null;
  memtotal?: number | null;
  netin?: number | null;
  netout?: number | null;
}

export const nodeMetrics = async (
  client: PveClient,
  node: string,
  timeframe: MetricTimeframe,
  now: Date,
): Promise<NodeMetrics> => {
  const rows = ((await client.get(`${nodePath(node)}/rrddata`, { timeframe, cf: "AVERAGE" })) ??
    []) as NodeRrdRow[];
  const points: MetricPoint[] = rows
    .filter((r) => typeof r.time === "number")
    .map((r) => {
      const cpu = finite(r.cpu);
      return {
        at: new Date((r.time ?? 0) * 1000),
        cpuPct: cpu === null ? null : clamp(cpu * 100),
        memPct: ratio(finite(r.memused), finite(r.memtotal)),
        diskReadBps: null,
        diskWriteBps: null,
        netInBps: finite(r.netin),
        netOutBps: finite(r.netout),
      };
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  return { node, timeframe, points, readAt: now };
};
