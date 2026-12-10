// Plans on the wire: statuses, actions, plan views and the plan routes' bodies.
import { z } from "zod";
import { actorSchema } from "./actor.js";
import { auditEntrySchema } from "./audit.js";

export const PLAN_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "expired",
  "invalid",
  "applying",
  "applied",
] as const;
export const PLAN_ACTIONS = [
  "vm.start",
  "vm.shutdown",
  "vm.reboot",
  "snapshot.create",
  "snapshot.rollback",
] as const;
export const PLAN_OUTCOMES = ["succeeded", "failed", "unknown"] as const;
export const STEP_STATUSES = [
  "pending",
  "running",
  "succeeded",
  "failed",
  "skipped",
  "unknown",
] as const;
export const VM_STATUSES = ["running", "stopped", "paused", "unknown"] as const;

export const planStatusSchema = z.enum(PLAN_STATUSES);
export const planActionSchema = z.enum(PLAN_ACTIONS);
export const planOutcomeSchema = z.enum(PLAN_OUTCOMES);
export const stepStatusSchema = z.enum(STEP_STATUSES);
export const vmStatusSchema = z.enum(VM_STATUSES);

export type PlanStatus = z.infer<typeof planStatusSchema>;
export type PlanAction = z.infer<typeof planActionSchema>;
export type PlanOutcome = z.infer<typeof planOutcomeSchema>;
export type StepStatus = z.infer<typeof stepStatusSchema>;
export type VmStatus = z.infer<typeof vmStatusSchema>;

const params = z.record(z.string(), z.unknown());

export const planStepSchema = z.object({
  index: z.number(),
  kind: planActionSchema,
  params,
  status: stepStatusSchema,
  taskRef: z.string().nullable(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  message: z.string().nullable(),
});
export type PlanStepView = z.infer<typeof planStepSchema>;

export const planTargetSchema = z.object({
  adapter: z.string(),
  node: z.string(),
  vmid: z.number(),
  name: z.string(),
});

export const fingerprintSchema = z.object({
  status: vmStatusSchema,
  node: z.string(),
  name: z.string(),
  lock: z.string().nullable(),
  configDigest: z.string().nullable(),
  targetCounter: z.number(),
  snapshotPresent: z.boolean().nullable(),
});

/** A plan as `planJson` serves it: every timestamp an ISO string. */
export const planSchema = z.object({
  id: z.string(),
  version: z.number(),
  createdAt: z.string(),
  action: planActionSchema,
  target: planTargetSchema,
  vmid: z.number(),
  params,
  requestedBy: actorSchema,
  fingerprint: fingerprintSchema,
  steps: z.array(planStepSchema),
  destructive: z.boolean(),
  /** What the operator should expect once the plan succeeds. */
  expectedResult: z.string(),
  status: planStatusSchema,
  expiresAt: z.string(),
  updatedAt: z.string(),
  approvalId: z.string().nullable(),
  outcome: planOutcomeSchema.nullable(),
  outcomeMessage: z.string().nullable(),
});
export type PlanView = z.infer<typeof planSchema>;

export const approvalSchema = z.object({
  id: z.string(),
  version: z.number(),
  createdAt: z.string(),
  planId: z.string(),
  decision: z.enum(["approve", "reject"]),
  operator: z.object({ subject: z.string(), issuer: z.string(), displayName: z.string() }),
  planVersion: z.number(),
  decidedAt: z.string(),
});
export type ApprovalView = z.infer<typeof approvalSchema>;

export const planDetailSchema = planSchema.extend({
  approval: approvalSchema.nullable(),
  trail: z.array(auditEntrySchema),
});
export type PlanDetailView = z.infer<typeof planDetailSchema>;

export const planPageSchema = z.object({
  plans: z.array(planSchema),
  nextCursor: z.string().nullable(),
});
export type PlanPage = z.infer<typeof planPageSchema>;
