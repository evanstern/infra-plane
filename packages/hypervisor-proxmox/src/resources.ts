// Allocation, history and disk growth over the PVE API (spec 062, research R2).
import {
  type HvDevice,
  type HvDeviceKind,
  type HvDisk,
  type MetricPoint,
  type MetricTimeframe,
  PortError,
  type TaskRef,
  type VmMetrics,
  type VmRef,
  type VmResources,
} from "@infra-plane/core";
import type { PveClient } from "./client.js";
import { vmPath } from "./snapshots.js";

type Config = Record<string, unknown>;

const DISK_KEY = /^(scsi|virtio|sata|ide)(\d+)$/;
const GIB = 1024 ** 3;
const UNIT_BYTES: Record<string, number> = { K: 1024, M: 1024 ** 2, G: GIB, T: 1024 ** 4 };

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown, fallback: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : fallback;
};
const optionsOf = (value: string): Map<string, string> => {
  const out = new Map<string, string>();
  for (const part of value.split(",").slice(1)) {
    const eq = part.indexOf("=");
    out.set(eq < 0 ? part : part.slice(0, eq), eq < 0 ? "" : part.slice(eq + 1));
  }
  return out;
};

/** `size=32G`, `size=512M`; a bare number is bytes. Null when the value has no size. */
const sizeGiB = (opts: Map<string, string>): number | null => {
  const m = /^(\d+(?:\.\d+)?)([KMGT])?$/.exec(opts.get("size") ?? "");
  if (!m) return null;
  const bytes = Number(m[1]) * (m[2] ? (UNIT_BYTES[m[2]] ?? 1) : 1);
  return bytes / GIB;
};

/** The VM's sized disks, in key order; cdroms and empty drives are not disks. */
export const parseDisks = (config: Config): HvDisk[] => {
  const disks: HvDisk[] = [];
  for (const [key, raw] of Object.entries(config)) {
    const m = DISK_KEY.exec(key);
    const value = str(raw);
    if (!m || value === null || value.startsWith("none")) continue;
    const opts = optionsOf(value);
    if (opts.get("media") === "cdrom") continue;
    const size = sizeGiB(opts);
    if (size === null) continue;
    const head = value.split(",")[0] ?? "";
    disks.push({
      id: key,
      sizeGiB: size,
      storage: head.includes(":") ? (head.split(":")[0] ?? null) : null,
      bus: m[1] ?? "",
    });
  }
  return disks;
};

interface PciRow {
  id?: string;
  class?: string;
  device_name?: string;
}

/** The node's PCI listing; null when the API user may not read it. */
const readPci = async (client: PveClient, node: string): Promise<PciRow[] | null> => {
  try {
    return ((await client.get(`/nodes/${encodeURIComponent(node)}/hardware/pci`)) ??
      []) as PciRow[];
  } catch (err) {
    if (err instanceof PortError) return null;
    throw err;
  }
};

const pciKind = (opts: Map<string, string>, row: PciRow | undefined): HvDeviceKind => {
  if (opts.get("x-vga") === "1") return "gpu";
  const cls = row?.class ?? "";
  if (cls.startsWith("0x03")) return "gpu";
  if (cls.startsWith("0x0c03")) return "usb";
  return "other";
};

const parseDevices = async (
  client: PveClient,
  node: string,
  config: Config,
): Promise<HvDevice[]> => {
  const keys = Object.keys(config).filter((k) => /^(hostpci|usb)\d+$/.test(k));
  const needsPci = keys.some((k) => k.startsWith("hostpci"));
  const pci = needsPci ? await readPci(client, node) : null;
  const devices: HvDevice[] = [];
  for (const key of keys) {
    const value = str(config[key]);
    if (value === null) continue;
    const opts = optionsOf(`,${value}`);
    if (key.startsWith("usb")) {
      const host = opts.get("host") ?? opts.get("mapping");
      if (host) devices.push({ id: key, kind: "usb", name: host });
      continue;
    }
    const head = value.split(",")[0] ?? "";
    const mapping = head.startsWith("mapping=") ? head.slice("mapping=".length) : null;
    const address = mapping === null ? (head.split(";")[0] ?? head) : "";
    const row =
      address === ""
        ? undefined
        : pci?.find((p) => p.id === address || (p.id ?? "").startsWith(`${address}.`));
    devices.push({
      id: key,
      kind: pciKind(opts, row),
      name: row?.device_name ?? mapping ?? address,
    });
  }
  return devices;
};

export const readConfig = async (client: PveClient, ref: VmRef): Promise<Config> =>
  ((await client.get(`${vmPath(ref)}/config`)) ?? {}) as Config;

export const vmResources = async (
  client: PveClient,
  ref: VmRef,
  now: Date,
): Promise<VmResources> => {
  const config = await readConfig(client, ref);
  const balloon = num(config.balloon, 0);
  return {
    ref: { ...ref },
    cores: num(config.cores, 1),
    sockets: num(config.sockets, 1),
    memoryMiB: num(config.memory, 512),
    balloonMiB: balloon > 0 ? balloon : null,
    disks: parseDisks(config),
    devices: await parseDevices(client, ref.node, config),
    readAt: now,
  };
};

interface RrdRow {
  time?: number;
  cpu?: number | null;
  mem?: number | null;
  maxmem?: number | null;
  diskread?: number | null;
  diskwrite?: number | null;
  netin?: number | null;
  netout?: number | null;
}

const orNull = (v: number | null | undefined): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const pct = (v: number): number => Math.min(100, Math.max(0, v));

export const vmMetrics = async (
  client: PveClient,
  ref: VmRef,
  timeframe: MetricTimeframe,
  now: Date,
): Promise<VmMetrics> => {
  const rows = ((await client.get(`${vmPath(ref)}/rrddata`, { timeframe, cf: "AVERAGE" })) ??
    []) as RrdRow[];
  const points: MetricPoint[] = rows
    .filter((r) => typeof r.time === "number")
    .map((r) => {
      const cpu = orNull(r.cpu);
      const mem = orNull(r.mem);
      const maxmem = orNull(r.maxmem);
      return {
        at: new Date((r.time ?? 0) * 1000),
        cpuPct: cpu === null ? null : pct(cpu * 100),
        memPct: mem === null || maxmem === null || maxmem <= 0 ? null : pct((mem / maxmem) * 100),
        diskReadBps: orNull(r.diskread),
        diskWriteBps: orNull(r.diskwrite),
        netInBps: orNull(r.netin),
        netOutBps: orNull(r.netout),
      };
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  return { ref: { ...ref }, timeframe, points, readAt: now };
};

/** A resize that PVE answered without a task is finished; taskStatus answers ok for this ref. */
const SYNC_PREFIX = "RESIZED:";
export const isSyncRef = (task: TaskRef): boolean => task.startsWith(SYNC_PREFIX);

export const resizeDisk = async (
  client: PveClient,
  ref: VmRef,
  disk: string,
  newSizeGiB: number,
): Promise<TaskRef> => {
  const config = await readConfig(client, ref);
  const lock = str(config.lock);
  if (lock !== null && lock !== "") throw new PortError("Conflict", `VM is locked (${lock})`);
  const current = parseDisks(config).find((d) => d.id === disk);
  if (!current) throw new PortError("NotFound", `disk '${disk}' does not exist`);
  if (!Number.isInteger(newSizeGiB) || newSizeGiB <= 0) {
    throw new PortError("Invalid", "the new size must be a whole number of GiB");
  }
  if (newSizeGiB <= current.sizeGiB) {
    throw new PortError(
      "Invalid",
      `the new size ${newSizeGiB} GiB must be larger than the current ${current.sizeGiB} GiB (a disk can only be grown)`,
    );
  }
  const answer = await client.put(`${vmPath(ref)}/resize`, { disk, size: `${newSizeGiB}G` });
  return typeof answer === "string" && answer.startsWith("UPID:")
    ? answer
    : `${SYNC_PREFIX}${ref.node}:${ref.vmid}:${disk}`;
};
