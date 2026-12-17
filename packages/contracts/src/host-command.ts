// Runbook host commands on the wire (spec 119, ADR-0075): the plan action `host.command`, its
// target and fingerprint, and the result a command run records. A command is a shell command text
// an operator's runbook run asks to run on one host, as the host's `runbook` account, after the
// plan that shows it was approved. Output is capped per stream; a non-zero exit is a result.
import { z } from "zod";
import { hostErrorWordSchema } from "./host-hygiene.js";

/** The plan action of a runbook command cell; it appears last in PLAN_ACTIONS. */
export const HOST_COMMAND_ACTIONS = ["host.command"] as const;
export const isHostCommandPlanAction = (action: string): boolean =>
  (HOST_COMMAND_ACTIONS as readonly string[]).includes(action);

/** The longest command text a cell may hold, before and after substitution (D1). */
export const HOST_COMMAND_MAX_CHARS = 4_000;
/** Characters kept of each output stream (D3). */
export const HOST_COMMAND_OUTPUT_MAX = 50_000;
export const HOST_COMMAND_TIMEOUT_DEFAULT_SEC = 60;
export const HOST_COMMAND_TIMEOUT_MAX_SEC = 600;

/** What the port returns for a command that ran, whatever its exit code. */
export const hostCommandResultSchema = z
  .object({
    exitCode: z.number().int(),
    stdout: z.string().max(HOST_COMMAND_OUTPUT_MAX),
    stderr: z.string().max(HOST_COMMAND_OUTPUT_MAX),
    durationMs: z.number().int().nonnegative(),
    /** True when either stream was cut at HOST_COMMAND_OUTPUT_MAX. */
    truncated: z.boolean(),
  })
  .strict();
export type HostCommandResult = z.infer<typeof hostCommandResultSchema>;

/**
 * What a plan keeps about a command it ran: the redacted, capped output, or the error word when
 * the command did not report a result. Stored on its own record so the plan, which agents can read,
 * never holds output; the runbook run reads it back.
 */
export const hostCommandRunSchema = z
  .object({
    planId: z.string(),
    entity: z.string(),
    account: z.string(),
    exitCode: z.number().int().nullable(),
    durationMs: z.number().int().nonnegative().nullable(),
    stdout: z.string(),
    stderr: z.string(),
    truncated: z.boolean(),
    /** The host error word when no result came back; null when the command ran to an exit. */
    error: hostErrorWordSchema.nullable(),
    errorMessage: z.string().nullable(),
  })
  .strict();
export type HostCommandRunView = z.infer<typeof hostCommandRunSchema>;

/**
 * What `GET /api/plans/:id/output` serves: the stored run of a `host.command` plan for the operator's
 * plan page, or null before the command ran and for every other action. Never on the plan itself.
 */
export const planOutputViewSchema = z.object({ run: hostCommandRunSchema.nullable() }).strict();
export type PlanOutputView = z.infer<typeof planOutputViewSchema>;

/** `params` of a `host.command` plan: the exact text and timeout, and which run step asked. */
export const hostCommandParamsSchema = z
  .object({
    command: z.string().min(1).max(HOST_COMMAND_MAX_CHARS),
    timeoutSec: z.number().int().min(1).max(HOST_COMMAND_TIMEOUT_MAX_SEC),
    runId: z.string().min(1),
    stepIndex: z.number().int().nonnegative(),
  })
  .strict();
export type HostCommandParams = z.infer<typeof hostCommandParamsSchema>;

/**
 * The plan target of `host.command`: the host entity, the account the command runs as, and the run
 * step that asked (D9). `name` is the entity; `vmid` is the VM id for `vm:` hosts and null for a node.
 */
export const hostCommandPlanTargetSchema = z.object({
  kind: z.literal("host-command"),
  entity: z.string(),
  account: z.string(),
  runId: z.string(),
  stepIndex: z.number().int().nonnegative(),
  name: z.string(),
  vmid: z.number().int().nullable(),
});
export type HostCommandPlanTarget = z.infer<typeof hostCommandPlanTargetSchema>;

/**
 * The fingerprint of a `host.command` plan: a hash of the command text, the timeout, the account
 * and whether the host still has one, and the per-target counter. Drift on any refuses apply.
 */
export const hostCommandFingerprintSchema = z.object({
  commandSha256: z.string(),
  timeoutSec: z.number(),
  account: z.string(),
  accountPresent: z.boolean(),
  targetCounter: z.number(),
});
export type HostCommandFingerprint = z.infer<typeof hostCommandFingerprintSchema>;
