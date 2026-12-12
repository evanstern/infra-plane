// Desired vs actual on the wire (spec 056): the drift report, one stack's three-way view, and the
// catalog facts that live state contradicts. Runtime-neutral: nothing here names a repository
// layout or a container engine.
import { z } from "zod";
import { iacWorkspaceFindingSchema, lastDriftCheckSchema } from "./iac-findings.js";

/** The Drift pill family's states (additions-proposal §1). */
export const DRIFT_STATES = ["in-sync", "drifted", "missing", "unknown"] as const;
export const driftStateSchema = z.enum(DRIFT_STATES);
export type DriftState = z.infer<typeof driftStateSchema>;

export const DRIFT_FINDING_KINDS = [
  "undeclared",
  "not-running",
  "image-differs",
  "unit-missing",
  "unit-extra",
  "host-differs",
  "on-host-differs",
  "conflicting-declarations",
  "unresolved-variable",
] as const;
export const driftFindingKindSchema = z.enum(DRIFT_FINDING_KINDS);
export type DriftFindingKind = z.infer<typeof driftFindingKindSchema>;

export const DESIRED_STATE_ROLES = ["declared", "on-host"] as const;
export const desiredStateRoleSchema = z.enum(DESIRED_STATE_ROLES);
export type DesiredStateRoleView = z.infer<typeof desiredStateRoleSchema>;

export const driftFindingSchema = z.object({
  kind: driftFindingKindSchema,
  /** The unit (compose service, quadlet, systemd unit) the finding is about; null for the whole stack. */
  unit: z.string().nullable(),
  declared: z.string().nullable(),
  actual: z.string().nullable(),
  /** The desired-state source that said it; null for a finding about live state alone. */
  sourceId: z.string().nullable(),
});
export type DriftFinding = z.infer<typeof driftFindingSchema>;

/** One unit in the stack's three-way view: image per column, null where a column does not say. */
export const driftUnitRowSchema = z.object({
  unit: z.string(),
  declared: z.string().nullable(),
  onHost: z.string().nullable(),
  running: z.string().nullable(),
});
export type DriftUnitRow = z.infer<typeof driftUnitRowSchema>;

export const stackDriftSchema = z.object({
  host: z.string(),
  stack: z.string(),
  declared: driftStateSchema,
  /** Null when no on-host source is configured. */
  onHost: driftStateSchema.nullable(),
  /** Null when no runtime is configured. */
  running: driftStateSchema.nullable(),
  findings: z.array(driftFindingSchema),
  /** Per-unit images for the stack's Changes tab. */
  units: z.array(driftUnitRowSchema),
});
export type StackDrift = z.infer<typeof stackDriftSchema>;

export const driftSourceStatusSchema = z.object({
  id: z.string(),
  adapter: z.string(),
  role: desiredStateRoleSchema,
  ok: z.boolean(),
  /** Redacted; names the file and line when a file did not parse. */
  error: z.string().nullable(),
  readAt: z.string(),
});
export type DriftSourceStatus = z.infer<typeof driftSourceStatusSchema>;

/** GET /api/drift and the `get_drift` tool (all stacks). */
export const driftReportSchema = z.object({
  stacks: z.array(stackDriftSchema),
  sources: z.array(driftSourceStatusSchema),
  readAt: z.string(),
  /** The latest scheduled check (spec 073); absent or null before the first one. */
  lastCheck: lastDriftCheckSchema.nullable().optional(),
  /** The latest IaC workspace findings (spec 073); absent when no check has run. */
  workspaces: z.array(iacWorkspaceFindingSchema).optional(),
});
export type DriftReport = z.infer<typeof driftReportSchema>;

export const FACT_DISAGREEMENT_FACTS = ["placement", "image"] as const;
export const factDisagreementSchema = z.object({
  service: z.string(),
  fact: z.enum(FACT_DISAGREEMENT_FACTS),
  /** What the catalog or the declaration says. */
  stated: z.string(),
  /** What live state shows. */
  live: z.string(),
});
export type FactDisagreement = z.infer<typeof factDisagreementSchema>;

/** Params of GET /api/drift/:host/:stack. */
export const driftStackParamSchema = z.object({
  host: z.string().min(1),
  stack: z.string().min(1),
});

/**
 * The kinds of evidence a `drift.detected` Inbox item can rest on (spec 073): the spec 056 join
 * (`stack`) and a scheduled check's runner diff (`config`).
 */
export const DRIFT_EVIDENCE_KINDS = ["stack", "config"] as const;
export const driftEvidenceKindSchema = z.enum(DRIFT_EVIDENCE_KINDS);
export type DriftEvidenceKind = z.infer<typeof driftEvidenceKindSchema>;
