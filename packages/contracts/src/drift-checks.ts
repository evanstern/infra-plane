// Scheduled drift checks on the wire (spec 073): one stored record per run of the `drift.check` job
// kind, the IaC findings a refresh-only plan produces, the per-stack reconcile setting and the
// read surfaces. No field here ever holds a secret or an attribute value: an IaC finding names a
// resource address, an action and attribute NAMES only; config diffs are redacted and size-capped
// before they are stored (FR-003, FR-012).
import { z } from "zod";
import { stackDriftSchema } from "./drift.js";
import { driftCheckOutcomeSchema, iacWorkspaceFindingSchema } from "./iac-findings.js";

/** The longest config diff kept per stack in a record (64 KiB, FR-003). */
export const DRIFT_CHECK_DIFF_MAX_BYTES = 65_536;

export const CONFIG_DRIFT_STATES = ["in-sync", "drifted", "not-checked", "failed"] as const;
export const configDriftStateSchema = z.enum(CONFIG_DRIFT_STATES);
export type ConfigDriftState = z.infer<typeof configDriftStateSchema>;

export const configDriftSchema = z.object({
  state: configDriftStateSchema,
  /** Why the stack was not checked or the check failed; null otherwise. */
  reason: z.string().nullable(),
  /** The runner's check-mode diff: redacted, at most 64 KiB; null when there is none. */
  diff: z
    .string()
    .max(DRIFT_CHECK_DIFF_MAX_BYTES + 8)
    .nullable(),
  /** The last deployed revision the check ran at; null when none. */
  revision: z.string().nullable(),
});
export type ConfigDrift = z.infer<typeof configDriftSchema>;

/** One stack in a check: the spec 056 join, the config result, and a skip reason. */
export const driftCheckStackSchema = z.object({
  /** `<host>/<stack>`. */
  key: z.string(),
  stack: stackDriftSchema,
  config: configDriftSchema,
  /** `deploying` when a deploy was in progress and the stack was left out of this run. */
  skipped: z.literal("deploying").nullable(),
});
export type DriftCheckStack = z.infer<typeof driftCheckStackSchema>;

export const reconcileOutcomeSchema = z.object({
  /** `<host>/<stack>`. */
  stack: z.string(),
  /** The plan this run proposed, or the open one that stood in the way; null when none. */
  planId: z.string().nullable(),
  /** One sentence: proposed, already open, not opted in, nothing to reconcile, or why not. */
  reason: z.string(),
});
export type ReconcileOutcome = z.infer<typeof reconcileOutcomeSchema>;

/** The stored record of one run (`drift-check`). */
export const driftCheckSchema = z.object({
  id: z.string(),
  startedAt: z.string(),
  finishedAt: z.string(),
  outcome: driftCheckOutcomeSchema,
  /** The schedule run that started it; null for a check started another way. */
  scheduleRunId: z.string().nullable(),
  /** Why the whole run failed (every source failed); null otherwise. */
  error: z.string().nullable().default(null),
  stacks: z.array(driftCheckStackSchema),
  workspaces: z.array(iacWorkspaceFindingSchema),
  reconcile: z.array(reconcileOutcomeSchema),
});
export type DriftCheckView = z.infer<typeof driftCheckSchema>;

export const DRIFT_CHECKS_LIMIT_MAX = 50;
export const DRIFT_CHECKS_LIMIT_DEFAULT = 10;

/** `?limit=` of GET /api/drift-checks and the `list_drift_checks` input. */
export const driftChecksQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(DRIFT_CHECKS_LIMIT_MAX).optional(),
});
export type DriftChecksQuery = z.infer<typeof driftChecksQuerySchema>;

/** A check without its bulky parts: counts only. */
export const driftCheckSummarySchema = z.object({
  id: z.string(),
  startedAt: z.string(),
  finishedAt: z.string(),
  outcome: driftCheckOutcomeSchema,
  stacksChecked: z.number().int().nonnegative(),
  stacksDrifted: z.number().int().nonnegative(),
  configDrifted: z.number().int().nonnegative(),
  workspacesDrifted: z.number().int().nonnegative(),
  workspacesFailed: z.number().int().nonnegative(),
  plansProposed: z.number().int().nonnegative(),
});
export type DriftCheckSummary = z.infer<typeof driftCheckSummarySchema>;

export const driftChecksResponseSchema = z.object({ checks: z.array(driftCheckSummarySchema) });
export type DriftChecksResponse = z.infer<typeof driftChecksResponseSchema>;

/** The reconcile setting of one stack (record `reconcile-setting`). */
export const reconcileSettingSchema = z.object({
  /** `<host>/<stack>`. */
  stack: z.string(),
  enabled: z.boolean(),
  setBy: z.string(),
  setAt: z.string(),
});
export type ReconcileSetting = z.infer<typeof reconcileSettingSchema>;

/** Where a stack's effective reconcile value comes from. */
export const RECONCILE_SOURCES = ["setting", "config", "off"] as const;
export const reconcileSourceSchema = z.enum(RECONCILE_SOURCES);
export type ReconcileSource = z.infer<typeof reconcileSourceSchema>;

/** Body of PUT /api/stacks/:host/:stack/reconcile. */
export const reconcileSwitchBodySchema = z.object({ enabled: z.boolean() });
export type ReconcileSwitchBody = z.infer<typeof reconcileSwitchBodySchema>;

/** The stored setting (or null) and what applies. */
export const reconcileViewSchema = z.object({
  stack: z.string(),
  setting: reconcileSettingSchema.nullable(),
  effective: z.boolean(),
  source: reconcileSourceSchema,
});
export type ReconcileView = z.infer<typeof reconcileViewSchema>;

/** The drift state a config result counts as: only `drifted` is drift. */
export const configDriftCounts = (c: ConfigDrift): boolean => c.state === "drifted";
