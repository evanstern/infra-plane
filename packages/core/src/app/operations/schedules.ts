// Operations for schedules (spec 047 D9): two reads offered to agents and six record writes that
// stay operator-only. A write changes only infra-plane's own `schedule` records, never an external
// system. A GateError becomes an OperationRefusal, so the audit wrapper records it as `refused`.
import {
  SCHEDULE_RUNS_LIMIT_DEFAULT,
  SCHEDULE_RUNS_LIMIT_MAX,
  scheduleCreateRequestSchema,
  scheduleIdSchema,
  scheduleUpdateRequestSchema,
} from "@infra-plane/contracts";
import { z } from "zod";
import { isGateError } from "../../domain/plan.js";
import {
  scheduleListJson,
  scheduleRunJson,
  scheduleRunsJson,
  scheduleWithLastRun,
} from "../scheduler/views.js";
import { defineOperation } from "./registry.js";
import { type OperationContext, type RecordPreview, refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const scheduleId = scheduleIdSchema.describe("The schedule id, as schedule_list shows it.");

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

/** The preview of a schedule write (spec 040): the one `schedule` record it would touch. */
const schedulePreview = async (
  { services }: OperationContext,
  id: string,
  summary: (title: string) => string,
): Promise<RecordPreview> => {
  const s = await gated(() => services.scheduler.get(id));
  return {
    summary: summary(s.title),
    reasonRequired: false,
    records: [
      { kind: "schedule", id: s.id, label: s.title, state: s.enabled ? "enabled" : "paused" },
    ],
  };
};

export const scheduleList = defineOperation({
  id: "schedule_list",
  description:
    "Lists the schedules infra-plane runs: title, job kind, cadence in words, next run, whether " +
    "it is paused, and its newest run. Also lists the job kinds a schedule can run.",
  input: z.object({}),
  effect: "read",
  hints: READ_ONLY,
  run: async ({ services }) => ({ ...(await gated(() => scheduleListJson(services.scheduler))) }),
});

export const scheduleRuns = defineOperation({
  id: "schedule_runs",
  description:
    "Lists the runs of one schedule, newest first: state, start time, lateness, summary and the " +
    "detail rows the job recorded. Pass nextCursor back as cursor for the next page.",
  input: z.object({
    scheduleId,
    limit: z.number().int().min(1).max(SCHEDULE_RUNS_LIMIT_MAX).optional(),
    cursor: z.string().min(1).optional(),
  }),
  effect: "read",
  hints: READ_ONLY,
  audit: { target: (a) => ({ scheduleId: a.scheduleId }) },
  run: async ({ services }, { scheduleId: id, limit, cursor }) => ({
    ...scheduleRunsJson(
      await gated(() =>
        services.scheduler.runs(id, {
          limit: limit ?? SCHEDULE_RUNS_LIMIT_DEFAULT,
          ...(cursor !== undefined ? { cursor } : {}),
        }),
      ),
    ),
  }),
});

export const scheduleCreate = defineOperation({
  id: "schedule_create",
  description:
    "Creates a schedule that runs a read or record job kind on a cadence. Writes only " +
    "infra-plane's own record.",
  input: scheduleCreateRequestSchema,
  effect: "record",
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: {
    target: (a) => ({ jobKind: a.jobKind }),
    resultTarget: (r) => ({ scheduleId: String(r.id) }),
  },
  preview: async (_ctx, a) => ({
    summary: `Create the schedule ${a.title}`,
    reasonRequired: false,
    records: [{ kind: "schedule", id: "new", label: a.title, state: "enabled" }],
  }),
  run: async ({ services, actor }, a) => ({
    ...(await gated(async () =>
      scheduleWithLastRun(
        services.scheduler,
        await services.scheduler.create(actor, {
          title: a.title,
          jobKind: a.jobKind,
          ...(a.input !== undefined ? { input: a.input } : {}),
          cadence: a.cadence,
        }),
      ),
    )),
  }),
});

export const scheduleUpdate = defineOperation({
  id: "schedule_update",
  description:
    "Changes a schedule's title, job kind, job input or cadence. A new cadence recomputes the " +
    "next run from now. Writes only infra-plane's own record.",
  input: scheduleUpdateRequestSchema.extend({ scheduleId }),
  effect: "record",
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: (a) => ({ scheduleId: a.scheduleId }) },
  preview: (ctx, a) =>
    schedulePreview(ctx, a.scheduleId, (title) => `Change the schedule ${title}`),
  run: async ({ services, actor }, { scheduleId: id, ...changes }) => ({
    ...(await gated(async () =>
      scheduleWithLastRun(
        services.scheduler,
        await services.scheduler.update(actor, id, {
          ...(changes.title !== undefined ? { title: changes.title } : {}),
          ...(changes.jobKind !== undefined ? { jobKind: changes.jobKind } : {}),
          ...(changes.input !== undefined ? { input: changes.input } : {}),
          ...(changes.cadence !== undefined ? { cadence: changes.cadence } : {}),
          ...(changes.version !== undefined ? { version: changes.version } : {}),
        }),
      ),
    )),
  }),
});

export const schedulePause = defineOperation({
  id: "schedule_pause",
  description: "Pauses a schedule: no future runs until it is resumed.",
  input: z.object({ scheduleId }),
  effect: "record",
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ scheduleId: a.scheduleId }) },
  preview: (ctx, a) => schedulePreview(ctx, a.scheduleId, (title) => `Pause the schedule ${title}`),
  inverse: { operation: "schedule_resume", input: (a) => ({ scheduleId: a.scheduleId }) },
  run: async ({ services, actor }, { scheduleId: id }) => ({
    ...(await gated(async () =>
      scheduleWithLastRun(services.scheduler, await services.scheduler.pause(actor, id)),
    )),
  }),
});

export const scheduleResume = defineOperation({
  id: "schedule_resume",
  description: "Resumes a paused schedule; its next run is computed from now.",
  input: z.object({ scheduleId }),
  effect: "record",
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ scheduleId: a.scheduleId }) },
  preview: (ctx, a) =>
    schedulePreview(ctx, a.scheduleId, (title) => `Resume the schedule ${title}`),
  inverse: { operation: "schedule_pause", input: (a) => ({ scheduleId: a.scheduleId }) },
  run: async ({ services, actor }, { scheduleId: id }) => ({
    ...(await gated(async () =>
      scheduleWithLastRun(services.scheduler, await services.scheduler.resume(actor, id)),
    )),
  }),
});

export const scheduleDelete = defineOperation({
  id: "schedule_delete",
  description: "Deletes a schedule. Its past runs stay on the Timeline. Cannot be undone.",
  input: z.object({ scheduleId }),
  effect: "record",
  hints: { readOnly: false, destructive: true, idempotent: false },
  audit: { target: (a) => ({ scheduleId: a.scheduleId }) },
  preview: (ctx, a) =>
    schedulePreview(ctx, a.scheduleId, (title) => `Delete the schedule ${title}?`),
  run: async ({ services, actor }, { scheduleId: id }) => {
    await gated(() => services.scheduler.delete(actor, id));
    return { deleted: true, id };
  },
});

export const scheduleRunNow = defineOperation({
  id: "schedule_run_now",
  description:
    "Starts a run of a schedule at once and returns the started run without waiting for it to end; read schedule_runs for the outcome. Does not move the cadence.",
  input: z.object({ scheduleId }),
  effect: "record",
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: (a) => ({ scheduleId: a.scheduleId }) },
  preview: (ctx, a) =>
    schedulePreview(ctx, a.scheduleId, (title) => `Run the schedule ${title} now`),
  run: async ({ services, actor }, { scheduleId: id }) => ({
    ...scheduleRunJson(await gated(() => services.scheduler.runNow(actor, id))),
  }),
});
