// Workload runtime on the wire (spec 044, ADR-0026): host state, stack detail, workloads,
// volumes, networks and log pages. Runtime-neutral: nothing here names Docker.
import { z } from "zod";

export const WORKLOAD_STATES = [
  "running",
  "stopped",
  "restarting",
  "paused",
  "exited",
  "unknown",
] as const;
export const WORKLOAD_HEALTHS = ["healthy", "unhealthy", "starting"] as const;
export const LOG_STREAMS = ["stdout", "stderr"] as const;

export const workloadStateSchema = z.enum(WORKLOAD_STATES);
export const workloadHealthSchema = z.enum(WORKLOAD_HEALTHS);
export const logStreamSchema = z.enum(LOG_STREAMS);
export type WorkloadState = z.infer<typeof workloadStateSchema>;
export type WorkloadHealth = z.infer<typeof workloadHealthSchema>;
export type LogStream = z.infer<typeof logStreamSchema>;

/** What an adapter can do; the product shows only that. */
export const runtimeCapabilitiesSchema = z.object({
  stacks: z.boolean(),
  volumes: z.boolean(),
  networks: z.boolean(),
  health: z.boolean(),
  logs: z.boolean(),
  logsFollow: z.boolean(),
  restart: z.boolean(),
  stop: z.boolean(),
});
export type RuntimeCapabilitiesView = z.infer<typeof runtimeCapabilitiesSchema>;

export const workloadSchema = z.object({
  host: z.string(),
  stack: z.string(),
  id: z.string(),
  name: z.string(),
  /**
   * The runtime-neutral name of the workload's definition (a compose service, a unit), so a running
   * workload can be matched to a declared one (spec 056). Absent or null when the adapter cannot say.
   */
  unit: z.string().nullable().optional(),
  image: z.object({ ref: z.string(), digest: z.string().nullable() }).nullable(),
  state: workloadStateSchema,
  /** Null when the adapter or the workload reports no health. */
  health: workloadHealthSchema.nullable(),
  startedAt: z.string().nullable(),
  restartCount: z.number().nullable(),
  observedAt: z.string(),
});
export type WorkloadView = z.infer<typeof workloadSchema>;

export const runtimeVolumeSchema = z.object({
  host: z.string(),
  name: z.string(),
  driver: z.string().nullable(),
  mounts: z.array(z.object({ workloadId: z.string(), path: z.string() })),
});
export type RuntimeVolumeView = z.infer<typeof runtimeVolumeSchema>;

export const runtimeNetworkSchema = z.object({
  host: z.string(),
  name: z.string(),
  driver: z.string().nullable(),
  workloadIds: z.array(z.string()),
});
export type RuntimeNetworkView = z.infer<typeof runtimeNetworkSchema>;

export const runtimeLogLineSchema = z.object({
  at: z.string().nullable(),
  workloadId: z.string(),
  stream: logStreamSchema.nullable(),
  text: z.string(),
});
export type RuntimeLogLineView = z.infer<typeof runtimeLogLineSchema>;

/**
 * The `end` frame of the workload log stream (`.../logs/stream`): the server sends `{}`. The
 * stream's `error` frame carries a `code`, so the one schema covers both closing frames.
 */
export const workloadLogEndFrameSchema = z.object({ code: z.string().optional() });
export type WorkloadLogEndFrame = z.infer<typeof workloadLogEndFrameSchema>;

export const stackSummarySchema = z.object({
  name: z.string(),
  workloads: z.number(),
  running: z.number(),
  notRunning: z.number(),
  unhealthy: z.number(),
});
export type StackSummary = z.infer<typeof stackSummarySchema>;

/** GET /api/runtime/hosts: one entry per configured host. */
export const runtimeHostStateSchema = z.object({
  name: z.string(),
  kind: z.string(),
  vmid: z.number().nullable(),
  capabilities: runtimeCapabilitiesSchema,
  reachable: z.boolean(),
  readAt: z.string().nullable(),
  /** Redacted. */
  error: z.string().nullable(),
  stacks: z.array(stackSummarySchema),
});
export type RuntimeHostState = z.infer<typeof runtimeHostStateSchema>;
export const runtimeHostListSchema = z.array(runtimeHostStateSchema);

/** GET /api/runtime/hosts/:host/stacks/:stack. A section is absent when the adapter cannot report it. */
export const stackDetailSchema = z.object({
  host: z.string(),
  name: z.string(),
  vmid: z.number().nullable(),
  reachable: z.boolean(),
  readAt: z.string().nullable(),
  error: z.string().nullable(),
  workloads: z.array(workloadSchema),
  volumes: z.array(runtimeVolumeSchema).optional(),
  networks: z.array(runtimeNetworkSchema).optional(),
});
export type StackDetail = z.infer<typeof stackDetailSchema>;

/** GET /api/runtime/hosts/:host/workloads/:id/logs. */
export const logPageSchema = z.object({
  lines: z.array(runtimeLogLineSchema),
  truncated: z.boolean(),
  searchedLines: z.number(),
});
export type LogPage = z.infer<typeof logPageSchema>;

/** Most lines one read returns or one search scans (research R5). */
export const MAX_LOG_TAIL = 5000;
/** Longest log line served; the rest is cut (research R5). */
export const MAX_LOG_LINE_BYTES = 4096;

/** Query of the logs route; values arrive as strings. */
export const logQuerySchema = z.object({
  tail: z.coerce.number().int().min(1).max(MAX_LOG_TAIL).optional(),
  since: z.string().datetime().optional(),
  q: z.string().min(1).max(200).optional(),
});
export type LogQuery = z.infer<typeof logQuerySchema>;

/** Params of workload.restart and workload.stop plans. */
export const workloadActionParamsSchema = z.object({
  timeoutSec: z.number().int().min(1).max(600).optional(),
});
export type WorkloadActionParams = z.infer<typeof workloadActionParamsSchema>;

/** The workload plan target on the wire (research R4). `vmid` is null for a host not placed on a VM. */
export const workloadPlanTargetSchema = z.object({
  kind: z.literal("workload"),
  host: z.string(),
  stack: z.string(),
  workloadId: z.string(),
  workloadName: z.string(),
  vmid: z.number().nullable(),
});
export type WorkloadPlanTarget = z.infer<typeof workloadPlanTargetSchema>;

/** The workload fingerprint: drift on id, image or counter (data-model). */
export const workloadFingerprintSchema = z.object({
  workloadId: z.string(),
  imageRef: z.string().nullable(),
  imageDigest: z.string().nullable(),
  state: workloadStateSchema,
  targetCounter: z.number(),
});
export type WorkloadFingerprint = z.infer<typeof workloadFingerprintSchema>;
