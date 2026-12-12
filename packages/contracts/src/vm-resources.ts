// VM resource views, console sessions and transcodes on the wire (spec 062, ADR-0034).
// Timestamps are ISO strings. Nothing here carries a hypervisor credential, ticket or address.
import { z } from "zod";

export const METRIC_TIMEFRAMES = ["hour", "day", "week"] as const;
export const HINT_KINDS = ["cpu-over", "mem-under", "mem-over", "disk-full"] as const;
export const HINT_SEVERITIES = ["info", "warning", "critical"] as const;
export const DEVICE_KINDS = ["gpu", "usb", "other"] as const;

export const metricTimeframeSchema = z.enum(METRIC_TIMEFRAMES);
export const hintKindSchema = z.enum(HINT_KINDS);
export const hintSeveritySchema = z.enum(HINT_SEVERITIES);
export const deviceKindSchema = z.enum(DEVICE_KINDS);
export type MetricTimeframe = z.infer<typeof metricTimeframeSchema>;
export type HintKind = z.infer<typeof hintKindSchema>;
export type HintSeverity = z.infer<typeof hintSeveritySchema>;
export type DeviceKind = z.infer<typeof deviceKindSchema>;

export const vmDiskSchema = z.object({
  /** The hypervisor's disk key, for example `scsi0`. */
  id: z.string(),
  sizeGiB: z.number(),
  storage: z.string().nullable(),
  bus: z.string(),
});
export type VmDiskView = z.infer<typeof vmDiskSchema>;

export const vmDeviceSchema = z.object({
  id: z.string(),
  kind: deviceKindSchema,
  name: z.string(),
});
export type VmDeviceView = z.infer<typeof vmDeviceSchema>;

export const vmResourcesSchema = z.object({
  vmid: z.number(),
  cores: z.number(),
  sockets: z.number(),
  memoryMiB: z.number(),
  /** Minimum balloon size; null when ballooning is not configured. */
  balloonMiB: z.number().nullable(),
  disks: z.array(vmDiskSchema),
  devices: z.array(vmDeviceSchema),
  readAt: z.string(),
});
export type VmResourcesView = z.infer<typeof vmResourcesSchema>;

export const metricPointSchema = z.object({
  at: z.string(),
  /** Percent of all vCPUs, 0 to 100. */
  cpuPct: z.number().nullable(),
  /** Percent of allocated memory, 0 to 100. */
  memPct: z.number().nullable(),
  diskReadBps: z.number().nullable(),
  diskWriteBps: z.number().nullable(),
  netInBps: z.number().nullable(),
  netOutBps: z.number().nullable(),
});
export type MetricPointView = z.infer<typeof metricPointSchema>;

export const metricSeriesSchema = z.object({
  vmid: z.number(),
  timeframe: metricTimeframeSchema,
  points: z.array(metricPointSchema),
  readAt: z.string(),
});
export type MetricSeriesView = z.infer<typeof metricSeriesSchema>;

/** Query of the metrics route. */
export const metricsQuerySchema = z.object({ timeframe: metricTimeframeSchema.default("day") });
export type MetricsQuery = z.infer<typeof metricsQuerySchema>;

export const hintSchema = z.object({
  kind: hintKindSchema,
  severity: hintSeveritySchema,
  /** One sentence for the operator. */
  sentence: z.string(),
  evidence: z.string(),
  /** The proposed value, for example `{ cores: 2 }`; null for a hint with none. */
  proposal: z.record(z.string(), z.number()).nullable(),
});
export type HintView = z.infer<typeof hintSchema>;

export const consoleSessionSchema = z.object({
  id: z.string(),
  vmid: z.number(),
  operator: z.string(),
  opened: z.string(),
  closed: z.string().nullable(),
  /** Why it closed: operator, idle, vm-stopped, error; null while open. */
  reason: z.string().nullable(),
});
export type ConsoleSessionView = z.infer<typeof consoleSessionSchema>;

export const transcodeSchema = z.object({
  server: z.string(),
  client: z.string(),
  item: z.string().nullable(),
  codec: z.string().nullable(),
  /** True when a hardware encoder is used; null when the server does not say. */
  hardware: z.boolean().nullable(),
});
export type TranscodeView = z.infer<typeof transcodeSchema>;

/** Params of a `vm.disk.grow` plan: an absolute new size; the gate refuses shrink and the ceiling. */
export const vmDiskGrowParamsSchema = z.object({
  disk: z.string().min(1),
  newSizeGiB: z.number().int().positive(),
});
export type VmDiskGrowParams = z.infer<typeof vmDiskGrowParamsSchema>;

/** One media server's state in a VM's transcode read. */
export const vmTranscodeServerSchema = z.object({
  name: z.string(),
  kind: z.string(),
  /** False when the server could not be read; its transcodes are then missing, not zero. */
  reachable: z.boolean(),
});
export type VmTranscodeServerView = z.infer<typeof vmTranscodeServerSchema>;

/** GET /api/vms/:vmid/transcodes: transcodes of the media servers placed on the VM (or a stack on it). */
export const vmTranscodesSchema = z.object({
  vmid: z.number(),
  servers: z.array(vmTranscodeServerSchema),
  transcodes: z.array(transcodeSchema),
  readAt: z.string(),
});
export type VmTranscodesView = z.infer<typeof vmTranscodesSchema>;

/** GET /api/vms/capabilities: what the hypervisor adapter offers, so the page shows only what works. */
export const vmCapabilitiesSchema = z.object({
  resources: z.boolean(),
  metrics: z.boolean(),
  resizeDisk: z.boolean(),
  console: z.boolean(),
  /** Spec 106: node allocation and history; absent reads as false. */
  nodeMetrics: z.boolean().optional(),
});
export type VmCapabilitiesView = z.infer<typeof vmCapabilitiesSchema>;

/**
 * What the resource routes answer: the view with `supported: true`, or `supported: false` and the
 * reason a capability is missing (never an error).
 */
const readOf = <T extends z.ZodRawShape>(shape: T) =>
  z.union([
    z.object({ supported: z.literal(true), ...shape }),
    z.object({ supported: z.literal(false), reason: z.string() }),
  ]);
export const vmResourcesReadSchema = readOf(vmResourcesSchema.shape);
export const metricSeriesReadSchema = readOf(metricSeriesSchema.shape);
export const hintsReadSchema = readOf({
  vmid: z.number(),
  hints: z.array(hintSchema),
  readAt: z.string(),
});
export const vmTranscodesReadSchema = readOf(vmTranscodesSchema.shape);
export type VmResourcesRead = z.infer<typeof vmResourcesReadSchema>;
export type MetricSeriesRead = z.infer<typeof metricSeriesReadSchema>;
export type HintsRead = z.infer<typeof hintsReadSchema>;
export type VmTranscodesRead = z.infer<typeof vmTranscodesReadSchema>;

// Node resource views (spec 106, ADR-0090): the node's allocation and the same metric series as a
// VM, without right-sizing hints.
export const nodeRefRequestSchema = z.object({ node: z.string().trim().min(1).max(128) });
export type NodeRefRequest = z.infer<typeof nodeRefRequestSchema>;

export const nodeResourcesSchema = z.object({
  node: z.string(),
  cores: z.number(),
  sockets: z.number(),
  memoryMiB: z.number(),
  /** Root disk, bytes; null when the hypervisor does not say. */
  diskTotalBytes: z.number().nullable(),
  diskUsedBytes: z.number().nullable(),
  uptimeSec: z.number(),
  readAt: z.string(),
});
export type NodeResourcesView = z.infer<typeof nodeResourcesSchema>;

export const nodeMetricSeriesSchema = z.object({
  node: z.string(),
  timeframe: metricTimeframeSchema,
  points: z.array(metricPointSchema),
  readAt: z.string(),
});
export type NodeMetricSeriesView = z.infer<typeof nodeMetricSeriesSchema>;

export const nodeResourcesReadSchema = readOf(nodeResourcesSchema.shape);
export const nodeMetricSeriesReadSchema = readOf(nodeMetricSeriesSchema.shape);
export type NodeResourcesRead = z.infer<typeof nodeResourcesReadSchema>;
export type NodeMetricSeriesRead = z.infer<typeof nodeMetricSeriesReadSchema>;
