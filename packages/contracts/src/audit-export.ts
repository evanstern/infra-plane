// Audit export settings on the wire (spec 123, ADR-0111): where audit spans are pushed, and how.
// The settings are listed in a file (IP_AUDIT_EXPORT_FILE) and edited in the app, layered the way
// host access is (spec 064, ADR-0043): the app's record overrides the file's fields, and is never
// written back. A header's value is never stored: it is named by a secret reference, an
// environment variable's name or a file's path, and read when a batch is sent.
import { z } from "zod";

/** The docs page a configuration error points to. */
export const AUDIT_EXPORT_DOCS_PAGE = "docs/audit-export.md";

/** Most rows one download returns; the route says so when it stops short. */
export const AUDIT_EXPORT_MAX_ROWS = 10_000;

/** How the push reaches a collector. `fake` keeps spans in memory, for tests and the demo. */
export const AUDIT_EXPORT_ADAPTERS = ["otlp-http", "fake"] as const;
export const auditExportAdapterSchema = z.enum(AUDIT_EXPORT_ADAPTERS, {
  error: `must be one of: ${AUDIT_EXPORT_ADAPTERS.join(", ")}`,
});
export type AuditExportAdapter = z.infer<typeof auditExportAdapterSchema>;

/** `IP_AUDIT_EXPORT_CONTENT`: "off" sends no arguments, "args" adds each row's own `args`. */
export const AUDIT_EXPORT_CONTENT = ["off", "args"] as const;
export const auditExportContentSchema = z.enum(AUDIT_EXPORT_CONTENT);
export type AuditExportContent = z.infer<typeof auditExportContentSchema>;

const headerName = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9-]+$/, "must be an HTTP header name, for example Authorization");

/**
 * One request header whose value is a secret reference: exactly one of `env` (the name of an
 * environment variable) or `file` (an absolute path whose first line is the value). `prefix` is
 * text put before the value, for example `Bearer `. No value is ever stored or returned.
 */
export const auditExportHeaderSchema = z
  .object({
    name: headerName,
    env: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "must be an environment variable name")
      .max(100)
      .optional(),
    file: z
      .string()
      .regex(/^\/[^\n\r\0]*$/, "must be an absolute path")
      .max(1024)
      .optional(),
    prefix: z.string().max(40).optional(),
  })
  .strict()
  .refine((h) => (h.env === undefined) !== (h.file === undefined), {
    message: "give exactly one of env (a variable name) or file (a path); never the value itself",
  });
export type AuditExportHeader = z.infer<typeof auditExportHeaderSchema>;

const endpoint = z
  .string()
  .max(1024)
  .refine((v) => {
    try {
      const u = new URL(v);
      return (u.protocol === "https:" || u.protocol === "http:") && u.username === "";
    } catch {
      return false;
    }
  }, "must be an http(s) URL without credentials, for example https://collector.example.internal:4318");

const intervalSec = z.number().int().min(10).max(86_400);
const settleSec = z.number().int().min(0).max(3_600);
const batchRows = z.number().int().min(1).max(5_000);
const serviceName = z.string().trim().min(1).max(100);

/** The settings as the file lists them. */
export const auditExportConfigSchema = z
  .object({
    adapter: auditExportAdapterSchema.default("otlp-http"),
    endpoint: endpoint.optional(),
    headers: z.array(auditExportHeaderSchema).max(10).default([]),
    serviceName: serviceName.default("infra-plane"),
    /** Seconds between pushes. */
    intervalSec: intervalSec.default(60),
    /** A trace is sent when its newest row is this old, so a turn leaves as one trace. */
    settleSec: settleSec.default(120),
    /** Most audit rows in one request. */
    batchRows: batchRows.default(500),
    /** True: the first push starts at the oldest row. False: it starts after the newest row. */
    backfill: z.boolean().default(false),
    enabled: z.boolean().default(true),
  })
  .strict()
  .refine((c) => c.adapter !== "otlp-http" || c.endpoint !== undefined, {
    path: ["endpoint"],
    message: "is required for the otlp-http adapter",
  });
export type AuditExportConfig = z.infer<typeof auditExportConfigSchema>;

/** The fields an app record may set; each one overrides the file's field of the same name. */
export const auditExportFieldsSchema = z
  .object({
    adapter: auditExportAdapterSchema.optional(),
    endpoint: endpoint.optional(),
    headers: z.array(auditExportHeaderSchema).max(10).optional(),
    serviceName: serviceName.optional(),
    intervalSec: intervalSec.optional(),
    settleSec: settleSec.optional(),
    batchRows: batchRows.optional(),
    backfill: z.boolean().optional(),
    enabled: z.boolean().optional(),
  })
  .strict();
export type AuditExportFields = z.infer<typeof auditExportFieldsSchema>;

/** `PUT /api/audit-export`: the fields, and the version the editor saw (null = create). */
export const auditExportPutRequestSchema = auditExportFieldsSchema.extend({
  expectedVersion: z.number().int().min(1).nullable(),
});
export type AuditExportPutRequest = z.infer<typeof auditExportPutRequestSchema>;

/** The body of a reset: an optional version to check. */
export const auditExportVersionRequestSchema = z
  .object({ expectedVersion: z.number().int().min(1).nullable().optional() })
  .strict();
export type AuditExportVersionRequest = z.infer<typeof auditExportVersionRequestSchema>;

export const AUDIT_EXPORT_ORIGINS = ["none", "file", "app"] as const;
export const auditExportOriginSchema = z.enum(AUDIT_EXPORT_ORIGINS);
export type AuditExportOrigin = z.infer<typeof auditExportOriginSchema>;

/** `off`: not configured or disabled. `idle`: on, nothing sent yet. `ok`: the last push worked. `error`: it did not. */
export const AUDIT_EXPORT_STATUSES = ["off", "idle", "ok", "error"] as const;
export const auditExportStatusSchema = z.enum(AUDIT_EXPORT_STATUSES);
export type AuditExportStatus = z.infer<typeof auditExportStatusSchema>;

export const auditExportHeaderViewSchema = z
  .object({
    name: z.string(),
    /** `env:NAME` or `file:/path`: the reference, never the value. */
    reference: z.string(),
    /** True when the reference resolves now (the variable is set, the file is readable). */
    set: z.boolean(),
  })
  .strict();
export type AuditExportHeaderView = z.infer<typeof auditExportHeaderViewSchema>;

export const auditExportStateViewSchema = z
  .object({
    /** The seq of the newest row already exported; null before the first push. */
    cursorSeq: z.number().int().nullable(),
    /** The last time a batch was accepted. */
    lastPushAt: z.string().nullable(),
    /** Rows accepted since the cursor was created (counted per batch, so a repeat counts again). */
    exportedRows: z.number().int().min(0),
    lastError: z.string().nullable(),
    lastErrorAt: z.string().nullable(),
    /** The last time the job looked for rows. */
    lastRunAt: z.string().nullable(),
  })
  .strict();
export type AuditExportStateView = z.infer<typeof auditExportStateViewSchema>;

export const auditExportViewSchema = z
  .object({
    status: auditExportStatusSchema,
    origin: auditExportOriginSchema,
    enabled: z.boolean(),
    adapter: auditExportAdapterSchema.nullable(),
    endpoint: z.string().nullable(),
    headers: z.array(auditExportHeaderViewSchema),
    serviceName: z.string(),
    intervalSec: z.number().int(),
    settleSec: z.number().int(),
    batchRows: z.number().int(),
    backfill: z.boolean(),
    /** From IP_AUDIT_EXPORT_CONTENT; not editable in the app. */
    content: auditExportContentSchema,
    /** What the settings are still missing for a push, in words; empty when complete. */
    problems: z.array(z.string()),
    state: auditExportStateViewSchema,
    /** The app record's version; null when the app holds no record. */
    recordVersion: z.number().int().min(1).nullable(),
    /** The fields the app record sets: what "reset" would drop. */
    overrides: auditExportFieldsSchema,
    /** The pinned OpenTelemetry GenAI semantic conventions version. */
    semconvVersion: z.string(),
    /** Most rows a download returns. */
    downloadMaxRows: z.number().int(),
  })
  .strict();
export type AuditExportView = z.infer<typeof auditExportViewSchema>;

/** `DELETE /api/audit-export`: what the reset dropped, and the settings as they are now. */
export const auditExportResetResultSchema = z
  .object({ removed: auditExportFieldsSchema, settings: auditExportViewSchema })
  .strict();
export type AuditExportResetResult = z.infer<typeof auditExportResetResultSchema>;

/** `GET /api/audit/export`: the filters of `GET /api/audit`, plus a seq range. */
export const auditExportQuerySchema = z
  .object({
    from: z.string().optional(),
    to: z.string().optional(),
    fromSeq: z.string().optional(),
    toSeq: z.string().optional(),
    actor: z.string().optional(),
    vmid: z.string().optional(),
    outcome: z.string().optional(),
    planId: z.string().optional(),
    surface: z.string().optional(),
    kind: z.string().optional(),
  })
  .strict();
export type AuditExportQuery = z.infer<typeof auditExportQuerySchema>;
