// Restore drills on the wire (spec 049): the drills run so far with their proofs, the declared
// checks, and the throwaway targets left behind. GET /api/drills and the `list_drills` tool.
import { z } from "zod";
import { planOutcomeSchema, planStatusSchema } from "./plans.js";

export const drillSchema = z.object({
  planId: z.string(),
  subject: z.string(),
  status: planStatusSchema,
  outcome: planOutcomeSchema.nullable(),
  /** The backup the drill restored; null when a plan record carries none. */
  backupId: z.string().nullable(),
  createdAt: z.string(),
  /** When an applied plan finished; null while it has not. */
  endedAt: z.string().nullable(),
  /** The restore proof the drill wrote; null when it wrote none (it failed before the check). */
  proof: z
    .object({ id: z.string(), outcome: z.enum(["passed", "failed"]), performedAt: z.string() })
    .nullable(),
  /** The checks that did not pass, by name ("boot", "agent", "file <path>"). */
  failedChecks: z.array(z.string()),
  /** The plan's teardown step failed or is unknown: a target may be left behind. */
  teardownFailed: z.boolean(),
});
export type DrillView = z.infer<typeof drillSchema>;

/** The drills of one subject or of every subject, newest first. */
export const drillsSchema = z.object({ drills: z.array(drillSchema) });
export type DrillsView = z.infer<typeof drillsSchema>;

export const drillDeclarationSchema = z.object({
  subject: z.string(),
  bootTimeoutSec: z.number(),
  files: z.array(z.object({ path: z.string(), sha256: z.string().optional() })),
});
export type DrillDeclarationView = z.infer<typeof drillDeclarationSchema>;

export const drillLeftoverSchema = z.object({
  targetId: z.string(),
  label: z.string(),
  planId: z.string().nullable(),
  at: z.string().nullable(),
});
export type DrillLeftoverView = z.infer<typeof drillLeftoverSchema>;

/** GET /api/drills: `configured: false` when no drill adapter is set up (the other fields are empty). */
export const drillsResponseSchema = z.object({
  configured: z.boolean(),
  declared: z.array(drillDeclarationSchema),
  drills: z.array(drillSchema),
  leftovers: z.array(drillLeftoverSchema),
});
export type DrillsResponse = z.infer<typeof drillsResponseSchema>;

export const drillsQuerySchema = z.object({ subject: z.string().optional() });
