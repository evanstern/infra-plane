// Schedules on the wire (spec 047): the schedule, its runs, the cadence and the write bodies.
// The cadence schema has the same shape as the core's, which stays the authority for next-run math.
import { z } from "zod";
import { actorSchema } from "./actor.js";

export const SCHEDULE_MIN_INTERVAL_MINUTES = 5;
export const SCHEDULE_TITLE_MAX = 120;

export const SCHEDULE_WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export const SCHEDULE_INTERVAL_UNITS = ["minutes", "hours", "days"] as const;

const UNIT_MINUTES = { minutes: 1, hours: 60, days: 1440 } as const;

const timeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "a time of day as HH:MM, 00:00 to 23:59");

export const cadenceSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("every"),
      n: z.number().int().min(1).max(10_000),
      unit: z.enum(SCHEDULE_INTERVAL_UNITS),
    })
    .refine((c) => c.n * UNIT_MINUTES[c.unit] >= SCHEDULE_MIN_INTERVAL_MINUTES, {
      message: `an interval must be at least ${SCHEDULE_MIN_INTERVAL_MINUTES} minutes`,
      path: ["n"],
    }),
  z.object({ kind: z.literal("daily"), at: timeOfDaySchema }),
  z.object({ kind: z.literal("weekly"), day: z.enum(SCHEDULE_WEEKDAYS), at: timeOfDaySchema }),
]);
export type CadenceView = z.infer<typeof cadenceSchema>;

export const SCHEDULE_RUN_STATES = [
  "pending",
  "running",
  "succeeded",
  "failed",
  "skipped",
] as const;
export const scheduleRunStateSchema = z.enum(SCHEDULE_RUN_STATES);
export type ScheduleRunStateView = z.infer<typeof scheduleRunStateSchema>;

export const scheduleRunRowSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);

export const scheduleRunSchema = z.object({
  id: z.string(),
  scheduleId: z.string(),
  jobKind: z.string(),
  state: scheduleRunStateSchema,
  trigger: z.enum(["schedule", "manual"]),
  scheduledFor: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  /** Milliseconds between the slot and the start; null until the run starts. */
  lateBy: z.number().nullable(),
  summary: z.string(),
  rows: z.array(scheduleRunRowSchema),
  errorCode: z.enum(["timeout", "interrupted", "job-error", "bad-input", "unknown-job"]).nullable(),
});
export type ScheduleRunView = z.infer<typeof scheduleRunSchema>;

export const scheduleSchema = z.object({
  id: z.string(),
  title: z.string(),
  jobKind: z.string(),
  input: z.unknown(),
  cadence: cadenceSchema,
  /** The cadence in words, for example "Every 15 minutes". */
  cadenceText: z.string(),
  enabled: z.boolean(),
  /** ISO time of the next slot; a paused schedule keeps the value it had. */
  nextRunAt: z.string(),
  lastRunId: z.string().nullable(),
  /** The newest run of any kind, skipped included; null when none yet. */
  lastRun: scheduleRunSchema.nullable(),
  createdBy: actorSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  version: z.number().int(),
});
export type ScheduleView = z.infer<typeof scheduleSchema>;

export const scheduleJobKindSchema = z.object({
  id: z.string(),
  title: z.string(),
  effect: z.enum(["read", "record"]),
});
export type ScheduleJobKindView = z.infer<typeof scheduleJobKindSchema>;

/** GET /api/schedules and `schedule_list`. */
export const scheduleListSchema = z.object({
  schedules: z.array(scheduleSchema),
  jobKinds: z.array(scheduleJobKindSchema),
});
export type ScheduleListView = z.infer<typeof scheduleListSchema>;

/** GET /api/schedules/:id/runs and `schedule_runs`; newest first. */
export const scheduleRunsPageSchema = z.object({
  runs: z.array(scheduleRunSchema),
  nextCursor: z.string().nullable(),
});
export type ScheduleRunsPage = z.infer<typeof scheduleRunsPageSchema>;

export const SCHEDULE_RUNS_LIMIT_DEFAULT = 20;
export const SCHEDULE_RUNS_LIMIT_MAX = 100;

/** Query of GET /api/schedules/:id/runs; values are strings. */
export const scheduleRunsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(SCHEDULE_RUNS_LIMIT_MAX).optional(),
  cursor: z.string().min(1).optional(),
});

export const scheduleIdSchema = z.string().min(1).max(200);
export const scheduleParamSchema = z.object({ id: scheduleIdSchema });

const titleSchema = z.string().trim().min(1).max(SCHEDULE_TITLE_MAX);
const jobInputSchema = z.record(z.string(), z.unknown());

/** POST /api/schedules. The job's own input schema is checked by the service. */
export const scheduleCreateRequestSchema = z.object({
  title: titleSchema,
  jobKind: z.string().min(1),
  input: jobInputSchema.optional(),
  cadence: cadenceSchema,
});
export type ScheduleCreateRequest = z.infer<typeof scheduleCreateRequestSchema>;

/** PATCH /api/schedules/:id. `version` makes the update refuse a stale edit. */
export const scheduleUpdateRequestSchema = z.object({
  title: titleSchema.optional(),
  jobKind: z.string().min(1).optional(),
  input: jobInputSchema.optional(),
  cadence: cadenceSchema.optional(),
  version: z.number().int().min(1).optional(),
});
export type ScheduleUpdateRequest = z.infer<typeof scheduleUpdateRequestSchema>;

export const scheduleDeleteResponseSchema = z.object({ deleted: z.literal(true), id: z.string() });
export type ScheduleDeleteResponse = z.infer<typeof scheduleDeleteResponseSchema>;
