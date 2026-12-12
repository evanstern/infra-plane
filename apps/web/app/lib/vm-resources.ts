// The VM Resources tab (spec 062): reads of the resource routes and the pure helpers that turn a
// metric series into chart payloads, a hint into a sentence with its action, and a transcode into
// words. Loaders live here, not in route modules (route-chunk splitting).
import {
  type ChartPayload,
  type HintsRead,
  hintsReadSchema,
  type MetricSeriesRead,
  type MetricTimeframe,
  metricSeriesReadSchema,
  type VmCapabilitiesView,
  type VmResourcesRead,
  type VmTranscodesRead,
  vmCapabilitiesSchema,
  vmResourcesReadSchema,
  vmTranscodesReadSchema,
} from "@infra-plane/contracts";
import { ApiError, request } from "~/lib/api";

export type { MetricTimeframe };

export const TIMEFRAMES: readonly { id: MetricTimeframe; label: string }[] = [
  { id: "hour", label: "Last hour" },
  { id: "day", label: "Last day" },
  { id: "week", label: "Last week" },
];

export function getVmCapabilities(): Promise<VmCapabilitiesView> {
  return request("/api/vms/capabilities", null, vmCapabilitiesSchema);
}

const path = (vmid: number | string, leaf: string) =>
  `/api/vms/${encodeURIComponent(String(vmid))}/${leaf}`;

export const getVmResources = (vmid: number | string): Promise<VmResourcesRead> =>
  request(path(vmid, "resources"), null, vmResourcesReadSchema);
export const getVmMetrics = (
  vmid: number | string,
  timeframe: MetricTimeframe,
): Promise<MetricSeriesRead> =>
  request(`${path(vmid, "metrics")}?timeframe=${timeframe}`, null, metricSeriesReadSchema);
export const getVmHints = (vmid: number | string): Promise<HintsRead> =>
  request(path(vmid, "hints"), null, hintsReadSchema);
export const getVmTranscodes = (vmid: number | string): Promise<VmTranscodesRead> =>
  request(path(vmid, "transcodes"), null, vmTranscodesReadSchema);

type Supported<T extends { supported: boolean }> = Extract<T, { supported: true }>;
export type VmResources = Supported<VmResourcesRead>;
export type MetricSeries = Supported<MetricSeriesRead>;
export type Hints = Supported<HintsRead>;
export type Transcodes = Supported<VmTranscodesRead>;
export type Hint = Hints["hints"][number];

export const isSupported = <T extends { supported: boolean }>(r: T | null): r is Supported<T> =>
  r !== null && r.supported === true;

/** `1.2 MB/s` style rate; null (a gap) is "-". */
export function formatRate(bytesPerSec: number): string {
  if (bytesPerSec >= 1024 ** 3) return `${(bytesPerSec / 1024 ** 3).toFixed(1)} GiB/s`;
  if (bytesPerSec >= 1024 ** 2) return `${(bytesPerSec / 1024 ** 2).toFixed(1)} MiB/s`;
  if (bytesPerSec >= 1024) return `${Math.round(bytesPerSec / 1024)} KiB/s`;
  return `${Math.round(bytesPerSec)} B/s`;
}

export function formatMemory(mib: number): string {
  return mib >= 1024 ? `${+(mib / 1024).toFixed(1)} GiB` : `${mib} MiB`;
}

type PointKey = keyof MetricSeries["points"][number];

/** What the charts read: the points of a VM's or a node's series. */
export type SeriesPoints = Pick<MetricSeries, "points">;

const seriesOf = (m: SeriesPoints, key: PointKey, label: string) => ({
  label,
  points: m.points.flatMap((p) => {
    const v = p[key];
    return typeof v === "number" ? [{ t: p.at, v: +v.toFixed(2) }] : [];
  }),
});

const chartOf = (
  m: SeriesPoints,
  unit: string,
  specs: readonly { key: PointKey; label: string }[],
  fmt: (v: number) => string,
): ChartPayload => {
  const series = specs.map((s) => seriesOf(m, s.key, s.label));
  const last = series[0]?.points.at(-1);
  return {
    series,
    threshold: null,
    unit,
    lastValueText: last ? fmt(last.v) : "no data",
    table: {
      columns: [
        { key: "t", label: "Time", type: "time" },
        ...series.map((s, i) => ({ key: `s${i}`, label: s.label, type: "number" as const })),
      ],
      rows: m.points.slice(-200).map((p) => ({
        t: p.at,
        ...Object.fromEntries(specs.map((s, i) => [`s${i}`, p[s.key] as number | null])),
      })),
    },
  };
};

export interface ResourceChart {
  id: "cpu" | "memory" | "disk" | "network";
  title: string;
  payload: ChartPayload;
}

/**
 * The charts of a series: CPU and memory in percent, disk and network in bytes per second. A node
 * (spec 106) has no disk throughput, so it asks for `disk: false`.
 */
export function metricCharts(m: SeriesPoints, opts: { disk?: boolean } = {}): ResourceChart[] {
  const pct = (v: number) => `${v}%`;
  const charts: ResourceChart[] = [
    {
      id: "cpu",
      title: "CPU use",
      payload: chartOf(m, "%", [{ key: "cpuPct", label: "CPU, % of all cores" }], pct),
    },
    {
      id: "memory",
      title: "Memory use",
      payload: chartOf(m, "%", [{ key: "memPct", label: "Memory, % of allocated" }], pct),
    },
    {
      id: "disk",
      title: "Disk throughput",
      payload: chartOf(
        m,
        "bytes",
        [
          { key: "diskReadBps", label: "Read per second" },
          { key: "diskWriteBps", label: "Write per second" },
        ],
        formatRate,
      ),
    },
    {
      id: "network",
      title: "Network throughput",
      payload: chartOf(
        m,
        "bytes",
        [
          { key: "netInBps", label: "In per second" },
          { key: "netOutBps", label: "Out per second" },
        ],
        formatRate,
      ),
    },
  ];
  return opts.disk === false ? charts.filter((c) => c.id !== "disk") : charts;
}

/** A transcode in words; a software one is marked, since the GPU is then idle. */
export function transcodeHardwareText(hardware: boolean | null): string {
  if (hardware === true) return "hardware";
  if (hardware === false) return "software (GPU not used)";
  return "not reported";
}

const SEVERITY_WORD = { info: "Advice", warning: "Warning", critical: "Critical" } as const;
export const severityWord = (s: Hint["severity"]): string => SEVERITY_WORD[s];

/** The new size a disk-full hint proposes, if it has one. */
export const proposedDiskSize = (h: Hint): number | null =>
  h.kind === "disk-full" && typeof h.proposal?.newSizeGiB === "number"
    ? h.proposal.newSizeGiB
    : null;

/** What the Resources tab shows, read in one go. A failed read of one part leaves the others. */
export interface VmResourcesData {
  resources: VmResourcesRead | null;
  metrics: MetricSeriesRead | null;
  hints: HintsRead | null;
  transcodes: VmTranscodesRead | null;
  /** The adapter can grow a disk (`resizeDisk`), so "Grow disk" is offered. */
  canGrow: boolean;
  error: string | null;
}

export async function loadVmResources(vmid: number | string): Promise<VmResourcesData> {
  const [caps, resources, metrics, hints, transcodes] = await Promise.allSettled([
    getVmCapabilities(),
    getVmResources(vmid),
    getVmMetrics(vmid, "day"),
    getVmHints(vmid),
    getVmTranscodes(vmid),
  ]);
  // A signed-out session fails every read alike; surface it so the loader answers SIGNED_OUT.
  for (const r of [caps, resources, metrics, hints, transcodes]) {
    if (r.status === "rejected" && r.reason instanceof ApiError && r.reason.status === 401) {
      throw r.reason;
    }
  }
  const value = <T>(r: PromiseSettledResult<T>): T | null =>
    r.status === "fulfilled" ? r.value : null;
  const failed = [resources, metrics].find((r) => r.status === "rejected");
  return {
    resources: value(resources),
    metrics: value(metrics),
    hints: value(hints),
    transcodes: value(transcodes),
    canGrow: value(caps)?.resizeDisk === true,
    error:
      failed && failed.status === "rejected" && failed.reason instanceof Error
        ? failed.reason.message
        : null,
  };
}
