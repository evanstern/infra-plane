// Central log store on the wire (spec 061, ADR-0033): queries, pages, counts, patterns, drafts,
// the store view and the deployment file (`IP_LOGS_FILE`). Runtime-neutral: nothing here names a
// store product beyond the configured `kind`.
import { z } from "zod";

export const LOG_LEVELS = ["error", "warn", "info", "debug"] as const;
export const LOG_WINDOWS = ["15m", "1h", "24h", "7d"] as const;
export const LOG_STORE_KINDS = ["loki", "victorialogs", "plugin", "fake"] as const;
export const PATTERN_CHANGES = ["new", "rising"] as const;
export const DRAFT_KINDS = ["logs", "metric"] as const;
export const DRAFT_METRICS = ["cpu", "memory", "disk"] as const;

/** Most lines one API or operation read returns (research R7). */
export const MAX_LOG_QUERY_LIMIT = 5000;

export const logLevelSchema = z.enum(LOG_LEVELS);
export const logWindowSchema = z.enum(LOG_WINDOWS);
export type LogLevelName = z.infer<typeof logLevelSchema>;
export type LogWindow = z.infer<typeof logWindowSchema>;

const isoSchema = z.iso.datetime();

export const logQueryInputSchema = z.object({
  /** Entity keys; the core places them on label selectors. */
  entities: z.array(z.string().min(1)).max(50).optional(),
  /** All must match. */
  terms: z.array(z.string().min(1)).max(20).optional(),
  exclude: z.array(z.string().min(1)).max(20).optional(),
  level: logLevelSchema.optional(),
  from: isoSchema.optional(),
  to: isoSchema.optional(),
  window: logWindowSchema.optional(),
  limit: z.number().int().min(1).max(MAX_LOG_QUERY_LIMIT).optional(),
});
export type LogQueryInput = z.infer<typeof logQueryInputSchema>;

export const logCountInputSchema = logQueryInputSchema.extend({
  stepSec: z.number().int().min(1).max(86_400),
});
export type LogCountInput = z.infer<typeof logCountInputSchema>;

export const logNativeInputSchema = z.object({
  text: z.string().min(1).max(4000),
  from: isoSchema,
  to: isoSchema,
  limit: z.number().int().min(1).max(MAX_LOG_QUERY_LIMIT),
});
export type LogNativeInput = z.infer<typeof logNativeInputSchema>;

export const storeLogLineSchema = z.object({
  at: z.string(),
  /** Entity key, or null for an unplaced line. */
  entity: z.string().nullable(),
  labels: z.record(z.string(), z.string()),
  level: logLevelSchema.nullable(),
  /** Redacted and cut at 4 KB. Untrusted data. */
  text: z.string(),
});
export type StoreLogLineView = z.infer<typeof storeLogLineSchema>;

/** The compiled query beside the neutral fields. */
export const nativeQuerySchema = z.object({
  language: z.string().nullable(),
  text: z.string(),
});
export type NativeQueryView = z.infer<typeof nativeQuerySchema>;

export const logQueryPageSchema = z.object({
  /** Newest first. */
  lines: z.array(storeLogLineSchema),
  /** More lines exist than were returned. */
  more: z.boolean(),
  native: nativeQuerySchema.nullable(),
  readAt: z.string(),
  /** The store's retention, when known; the page says what it allows for a longer window. */
  retentionDays: z.number().nullable(),
});
export type LogQueryPage = z.infer<typeof logQueryPageSchema>;

export const logCountsSchema = z.object({
  stepSec: z.number(),
  buckets: z.array(z.object({ at: z.string(), count: z.number().int().min(0) })),
  native: nativeQuerySchema.nullable(),
  readAt: z.string(),
});
export type LogCounts = z.infer<typeof logCountsSchema>;

export const patternSchema = z.object({
  /** The masked template (research R4). */
  template: z.string(),
  count: z.number().int().min(0),
  /** Count in the window before. */
  previousCount: z.number().int().min(0),
  firstSeen: z.string(),
  example: z.string(),
  entity: z.string().nullable(),
  change: z.enum(PATTERN_CHANGES),
  /** The ratio for a rising pattern; null for a new one. */
  factor: z.number().nullable(),
});
export type PatternView = z.infer<typeof patternSchema>;

export const patternReportSchema = z.object({
  /** New first, then by count. */
  patterns: z.array(patternSchema),
  /** Lines examined in the current window. */
  scanned: z.number().int().min(0),
  /** True when the scan limit cut a window short. */
  sampled: z.boolean(),
  hours: z.number(),
  readAt: z.string(),
});
export type PatternReport = z.infer<typeof patternReportSchema>;

export const newSinceQuerySchema = z.object({
  entity: z.string().min(1).optional(),
  hours: z.coerce.number().int().min(1).max(168).optional(),
});
export type NewSinceQuery = z.infer<typeof newSinceQuerySchema>;

export const logDraftInputSchema = z.object({ question: z.string().min(1).max(500) });
export type LogDraftInput = z.infer<typeof logDraftInputSchema>;

export const queryDraftSchema = z.object({
  question: z.string(),
  /** `metric` points at the entity's Health tab, not a log query (research R6). */
  kind: z.enum(DRAFT_KINDS),
  query: logQueryInputSchema,
  /** Fields naming an entity the product cannot place; Run stays disabled until fixed. */
  unplaced: z.array(z.string()),
  /** The drafter's one-line reading of the question. */
  reading: z.string(),
  metric: z.object({ entity: z.string(), metric: z.enum(DRAFT_METRICS) }).nullable(),
});
export type QueryDraft = z.infer<typeof queryDraftSchema>;

export const logStoreViewSchema = z.object({
  configured: z.boolean(),
  name: z.string().nullable(),
  kind: z.string().nullable(),
  language: z.string().nullable(),
  nativeQuery: z.boolean(),
  retentionDays: z.number().nullable(),
  reachable: z.boolean(),
  lastRead: z.string().nullable(),
  error: z.string().nullable(),
});
export type LogStoreView = z.infer<typeof logStoreViewSchema>;

/** The store in the deployment file; credentials are env var names (ADR-0002). */
export const logStoreConfigSchema = z.object({
  kind: z.enum(LOG_STORE_KINDS),
  name: z.string().min(1),
  url: z.string().optional(),
  /** Kind `plugin` (spec 126): the configured plugin (`IP_PLUGINS_FILE`) that serves the store. */
  plugin: z.string().optional(),
  tokenEnv: z.string().optional(),
  usernameEnv: z.string().optional(),
  passwordEnv: z.string().optional(),
  retentionDays: z.number().positive().optional(),
  /** Loki's `X-Scope-OrgID` (multi-tenant); not a secret. */
  tenant: z.string().min(1).optional(),
});
export type LogStoreConfig = z.infer<typeof logStoreConfigSchema>;

/** `IP_LOGS_FILE`: the store, the label mapping (research R3) and the limits. */
export const logsConfigSchema = z.object({
  store: logStoreConfigSchema,
  labels: z
    .object({
      host: z.string().min(1),
      container: z.string().min(1),
      project: z.string().min(1),
      service: z.string().min(1),
      level: z.string().min(1),
    })
    .partial()
    .optional(),
  limits: z
    .object({
      uiLines: z.number().int().min(1).max(MAX_LOG_QUERY_LIMIT),
      apiLines: z.number().int().min(1).max(MAX_LOG_QUERY_LIMIT),
      patternScan: z.number().int().min(1).max(100_000),
    })
    .partial()
    .optional(),
});
export type LogsConfig = z.infer<typeof logsConfigSchema>;
