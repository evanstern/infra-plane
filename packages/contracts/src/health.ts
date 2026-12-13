// Unified health on the wire (spec 045, ADR-0027): checks, host metrics, findings, the report and
// the per-entity view. Runtime-neutral: nothing here names a monitor.
import { z } from "zod";

export const CHECK_STATES = ["up", "down", "flapping", "silent"] as const;
export const CHECK_KINDS = [
  "http",
  "tcp",
  "dns",
  "container",
  "share",
  "volume",
  "detector",
  "other",
] as const;
export const FINDING_KINDS = [
  "silent",
  "never-fails",
  "misconfigured",
  "disk-pressure",
  "logs-uncapped",
] as const;
export const FINDING_SEVERITIES = ["warning", "critical"] as const;
export const HOST_STATUSES = ["up", "down", "paused", "unknown"] as const;
export const HEALTH_SOURCE_KINDS = ["gatus", "beszel", "hypervisor", "plugin", "fake"] as const;

export const checkStateSchema = z.enum(CHECK_STATES);
export const checkKindSchema = z.enum(CHECK_KINDS);
export const findingKindSchema = z.enum(FINDING_KINDS);
export const findingSeveritySchema = z.enum(FINDING_SEVERITIES);
export const hostStatusSchema = z.enum(HOST_STATUSES);
export type CheckState = z.infer<typeof checkStateSchema>;
export type CheckKind = z.infer<typeof checkKindSchema>;
export type FindingKind = z.infer<typeof findingKindSchema>;
export type FindingSeverity = z.infer<typeof findingSeveritySchema>;
export type HostStatus = z.infer<typeof hostStatusSchema>;

export const healthCheckSchema = z.object({
  /** `<source>:<monitor id>`. */
  id: z.string(),
  /** Source name from configuration, or `runtime`. */
  source: z.string(),
  name: z.string(),
  group: z.string().nullable(),
  /** Entity key, or null when the check cannot be placed. */
  entity: z.string().nullable(),
  kind: checkKindSchema,
  intervalSec: z.number().nullable(),
  state: checkStateSchema,
  since: z.string().nullable(),
  last: z
    .object({
      at: z.string(),
      success: z.boolean(),
      durationMs: z.number().nullable(),
      message: z.string().nullable(),
    })
    .nullable(),
  /** Up to 50, newest first. */
  history: z.array(z.object({ at: z.string(), success: z.boolean() })).max(50),
});
export type HealthCheckView = z.infer<typeof healthCheckSchema>;

export const metricsSampleSchema = z.object({
  entity: z.string().nullable(),
  name: z.string(),
  status: hostStatusSchema,
  cpuPct: z.number().nullable(),
  memPct: z.number().nullable(),
  diskPct: z.number().nullable(),
  at: z.string(),
  source: z.string(),
});
export type MetricsSampleView = z.infer<typeof metricsSampleSchema>;

export const findingSchema = z.object({
  id: z.string(),
  kind: findingKindSchema,
  severity: findingSeveritySchema,
  entity: z.string().nullable(),
  checkId: z.string().nullable(),
  /** One sentence, no secrets. */
  reason: z.string(),
});
export type FindingView = z.infer<typeof findingSchema>;

export const healthSourceStatusSchema = z.object({
  name: z.string(),
  kind: z.string(),
  reachable: z.boolean(),
  readAt: z.string().nullable(),
  error: z.string().nullable(),
});
export type HealthSourceStatus = z.infer<typeof healthSourceStatusSchema>;

export const healthReportSchema = z.object({
  /** Worst first: down, flapping, silent, up; then entity. */
  checks: z.array(healthCheckSchema),
  findings: z.array(findingSchema),
  metrics: z.array(metricsSampleSchema),
  sources: z.array(healthSourceStatusSchema),
});
export type HealthReportView = z.infer<typeof healthReportSchema>;

export const entityHealthSchema = healthReportSchema.extend({
  worst: checkStateSchema.nullable(),
});
export type EntityHealthView = z.infer<typeof entityHealthSchema>;

export const healthReportQuerySchema = z.object({
  state: checkStateSchema.optional(),
  findingsOnly: z.boolean().optional(),
});
export type HealthReportQuery = z.infer<typeof healthReportQuerySchema>;

/**
 * A source in the deployment file (`IP_HEALTH_SOURCES_FILE`); credentials are env var names. Kind
 * `hypervisor` (spec 106) names no URL or credential: it reads through `IP_HYPERVISOR`.
 */
export const healthSourceConfigSchema = z.object({
  name: z.string().min(1),
  kind: z.enum(HEALTH_SOURCE_KINDS),
  url: z.string().optional(),
  tokenEnv: z.string().optional(),
  /** Gatus basic auth (with `passwordEnv`). */
  usernameEnv: z.string().optional(),
  identityEnv: z.string().optional(),
  passwordEnv: z.string().optional(),
  placement: z
    .object({
      group: z.enum(["host", "vm", "ignore"]),
      name: z.enum(["stack", "service", "workload", "ignore"]),
    })
    .optional(),
  overrides: z.record(z.string(), z.string()).optional(),
  /** Kind `plugin` (spec 126): the configured plugin (`IP_PLUGINS_FILE`) that serves this source... */
  plugin: z.string().optional(),
  /** ...and which port it fills: its checks or its host and container metrics. */
  port: z.enum(["checks", "metrics"]).optional(),
  thresholds: z
    .object({
      downAfter: z.number().int().positive(),
      flapChanges: z.number().int().positive(),
      silentIntervals: z.number().positive(),
      neverFailsDays: z.number().positive(),
      diskWarn: z.number().min(0).max(100),
      diskCrit: z.number().min(0).max(100),
    })
    .partial()
    .optional(),
});
export type HealthSourceConfig = z.infer<typeof healthSourceConfigSchema>;
