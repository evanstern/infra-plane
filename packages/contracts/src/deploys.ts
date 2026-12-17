// Deploys on the wire (spec 058): the previews a stack plan carries, the events a runner streams,
// the stored record of each applied deploy, and `GET /api/deploys`. No field here ever holds a
// secret value: text is redacted before it is streamed or stored (FR-006).
import { z } from "zod";
import { sandboxCheckEvidenceSchema } from "./sandbox.js";

/** What a plan shows before approval. `compose-diff` is made by the core from the desired state. */
export const DEPLOY_PREVIEW_KINDS = [
  "compose-diff",
  "check-diff",
  "dry-run",
  // The network family (spec 074): a per-file unified diff, and a table of record changes.
  "route-diff",
  "record-table",
  // The iac family (spec 076): one planned change per line, `<action>\t<address>`.
  "iac-plan",
  // The ext family (spec 078): the server, the tool and the arguments a pass-through call would send.
  "ext-call",
  // The host.command family (spec 119): the host, account, timeout and exact command text.
  "host-command",
  // The cert.renew family (spec 111): the host, account, timeout and exact argv lists.
  "cert-renewal",
  // The network.scan plan (spec 129): the subnet, the probes and the traffic they send.
  "network-scan",
  // The sandbox check (spec 181): a configuration checked in a throwaway sandbox before approval.
  "sandbox-check",
] as const;
export const deployPreviewKindSchema = z.enum(DEPLOY_PREVIEW_KINDS);
export type DeployPreviewKind = z.infer<typeof deployPreviewKindSchema>;

/** The longest preview text kept on a plan (200 KB); longer text is cut and `truncated` is set. */
export const DEPLOY_PREVIEW_MAX_BYTES = 200_000;

export const deployPreviewSchema = z.object({
  kind: deployPreviewKindSchema,
  ok: z.boolean(),
  /** Redacted. Empty when the preview failed. */
  text: z.string(),
  /** Why the preview failed; null when it did not. */
  error: z.string().nullable(),
  truncated: z.boolean(),
  /** For `sandbox-check` (spec 181 D8): the structured evidence; the text is its excerpt. */
  sandbox: sandboxCheckEvidenceSchema.optional(),
});
export type DeployPreview = z.infer<typeof deployPreviewSchema>;

export const RUNNER_EVENT_KINDS = [
  "task-start",
  "ok",
  "changed",
  "failed",
  "skipped",
  "line",
] as const;
export const runnerEventKindSchema = z.enum(RUNNER_EVENT_KINDS);
export type RunnerEventKind = z.infer<typeof runnerEventKindSchema>;

export const runnerEventSchema = z.object({
  seq: z.number().int().nonnegative(),
  at: z.string(),
  kind: runnerEventKindSchema,
  /** Redacted. */
  text: z.string(),
});
export type RunnerEventView = z.infer<typeof runnerEventSchema>;

export const DEPLOY_KINDS = ["deploy", "rollback"] as const;
export const DEPLOY_OUTCOMES = ["running", "succeeded", "failed"] as const;
export const deployKindSchema = z.enum(DEPLOY_KINDS);
export const deployOutcomeSchema = z.enum(DEPLOY_OUTCOMES);
export type DeployKind = z.infer<typeof deployKindSchema>;
export type DeployOutcome = z.infer<typeof deployOutcomeSchema>;

/** The last events a deploy record keeps. */
export const DEPLOY_LAST_EVENTS = 20;

export const deployRecordSchema = z.object({
  id: z.string(),
  host: z.string(),
  stack: z.string(),
  revision: z.string(),
  previousRevision: z.string().nullable(),
  runnerId: z.string(),
  kind: deployKindSchema,
  outcome: deployOutcomeSchema,
  planId: z.string(),
  /** Who approved the plan; the requester when no approval is recorded. */
  actor: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  eventCount: z.number().int().nonnegative(),
  lastEvents: z.array(runnerEventSchema).max(DEPLOY_LAST_EVENTS),
});
export type DeployRecordView = z.infer<typeof deployRecordSchema>;

/** `stack=<host>/<stack>` of GET /api/deploys. */
export const deploysQuerySchema = z.object({ stack: z.string().min(1) });
export type DeploysQuery = z.infer<typeof deploysQuerySchema>;

/** The runner that serves a stack: its id, kind and the previews it offers. */
export const deployRunnerInfoSchema = z.object({
  id: z.string(),
  kind: z.string(),
  previews: z.array(deployPreviewKindSchema),
});
export type DeployRunnerInfo = z.infer<typeof deployRunnerInfoSchema>;

/**
 * GET /api/deploys: the stack's deploys newest first, with what the page needs to offer Deploy and
 * Roll back: the runner that serves the stack (null when none does), the revision the source
 * declares now (null when it holds no files for the stack) and whether the source can serve an old
 * revision (null when unknown).
 */
export const deploysResponseSchema = z.object({
  deploys: z.array(deployRecordSchema),
  runner: deployRunnerInfoSchema.nullable(),
  declaredRevision: z.string().nullable(),
  history: z.boolean().nullable(),
});
export type DeploysResponse = z.infer<typeof deploysResponseSchema>;

/** The stack plan target (spec 058): one stack on one runtime host, at a revision. */
export const stackPlanTargetSchema = z.object({
  kind: z.literal("stack"),
  host: z.string(),
  stack: z.string(),
  revision: z.string(),
  previousRevision: z.string().nullable(),
  /** Always null: a stack is not placed on a VM by the plan. */
  vmid: z.null(),
});
export type StackPlanTarget = z.infer<typeof stackPlanTargetSchema>;

/**
 * The fingerprint of a stack plan (R5): the revision the source declared at plan time and the
 * image refs the stack's workloads were running, sorted. Drift on either refuses the apply.
 */
export const stackFingerprintSchema = z.object({
  host: z.string(),
  stack: z.string(),
  revision: z.string(),
  images: z.array(z.string()),
  targetCounter: z.number(),
});
export type StackFingerprint = z.infer<typeof stackFingerprintSchema>;

/** The stack actions: each is the single step of its plan. */
export const STACK_PLAN_ACTIONS = ["stack.deploy", "stack.rollback"] as const;
export const isStackPlanAction = (action: string): boolean =>
  (STACK_PLAN_ACTIONS as readonly string[]).includes(action);
