// IaC findings and the latest-check pointer on the wire (spec 073). Split from drift-checks.ts so
// drift.ts can carry them without an import cycle. Names only: never a value (FR-012).
import { z } from "zod";

/** What `attributes[]` holds for an attribute the plan marks sensitive: its name is not kept. */
export const IAC_SENSITIVE_ATTRIBUTE = "(sensitive)";

/** Why an IaC workspace could not be checked (data-model error words). */
export const IAC_ERROR_WORDS = [
  "timeout",
  "not-installed",
  "exit-error",
  "unparseable",
  "unreachable",
] as const;
export const iacErrorWordSchema = z.enum(IAC_ERROR_WORDS);
export type IacErrorWord = z.infer<typeof iacErrorWordSchema>;

export const IAC_WORKSPACE_STATES = ["in-sync", "drifted", "failed"] as const;
export const iacWorkspaceStateSchema = z.enum(IAC_WORKSPACE_STATES);
export type IacWorkspaceState = z.infer<typeof iacWorkspaceStateSchema>;

/** One resource whose real state differs from the recorded state. Never a value. */
export const iacResourceDriftSchema = z.object({
  /** The resource address, for example `proxmox_vm.example`. */
  addr: z.string(),
  /** The plan's action word for the resource (`update`, `delete`, `create`, `replace`, ...). */
  action: z.string(),
  /** Names of the changed attributes; `(sensitive)` stands for one the plan marks sensitive. */
  attributes: z.array(z.string()),
  /** At least one changed attribute is sensitive. */
  sensitive: z.boolean(),
});
export type IacResourceDrift = z.infer<typeof iacResourceDriftSchema>;

/** One workspace's result: the port's answer and the record's `workspaces[]` entry. */
export const iacWorkspaceFindingSchema = z.object({
  id: z.string(),
  state: iacWorkspaceStateSchema,
  /** Set when `state` is `failed`; null otherwise. */
  errorWord: iacErrorWordSchema.nullable(),
  resources: z.array(iacResourceDriftSchema),
  /** Exit 2 with no drift lines parsed: drift is reported with "details unavailable" (R1). */
  detailsUnavailable: z.boolean().default(false),
});
export type IacWorkspaceFinding = z.infer<typeof iacWorkspaceFindingSchema>;

/** What a workspace is, for the Drift report and `describe()`. Names only. */
export const iacWorkspaceInfoSchema = z.object({
  id: z.string(),
  adapter: z.string(),
});
export type IacWorkspaceInfo = z.infer<typeof iacWorkspaceInfoSchema>;

export const DRIFT_CHECK_OUTCOMES = ["succeeded", "failed"] as const;
export const driftCheckOutcomeSchema = z.enum(DRIFT_CHECK_OUTCOMES);
export type DriftCheckOutcome = z.infer<typeof driftCheckOutcomeSchema>;

/** The latest check in short, for `GET /api/drift` and `get_drift`. */
export const lastDriftCheckSchema = z.object({
  id: z.string(),
  finishedAt: z.string(),
  outcome: driftCheckOutcomeSchema,
});
export type LastDriftCheck = z.infer<typeof lastDriftCheckSchema>;
