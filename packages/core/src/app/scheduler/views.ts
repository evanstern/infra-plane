// Read models the HTTP API and the operations both serve for schedules, typed against the contract.
import type {
  ScheduleListView,
  ScheduleRunsPage,
  ScheduleRunView,
  ScheduleView,
} from "@infra-plane/contracts";
import type { PageResult } from "../../ports/record-store.js";
import { describeCadence } from "./cadence.js";
import type { Schedule, ScheduleRun, SchedulerService } from "./service.js";

export const scheduleRunJson = (r: ScheduleRun): ScheduleRunView => ({
  id: r.id,
  scheduleId: r.scheduleId,
  jobKind: r.jobKind,
  state: r.state,
  trigger: r.trigger,
  scheduledFor: r.scheduledFor,
  startedAt: r.startedAt,
  finishedAt: r.finishedAt,
  lateBy: r.lateBy,
  summary: r.summary,
  rows: r.rows.map((row) => ({ ...row })),
  errorCode: r.errorCode,
});

export const scheduleJson = (s: Schedule, lastRun: ScheduleRun | null): ScheduleView => ({
  id: s.id,
  title: s.title,
  jobKind: s.jobKind,
  input: s.input,
  cadence: s.cadence,
  cadenceText: describeCadence(s.cadence),
  enabled: s.enabled,
  nextRunAt: s.nextRunAt,
  lastRunId: s.lastRunId,
  lastRun: lastRun ? scheduleRunJson(lastRun) : null,
  createdBy: s.createdBy as ScheduleView["createdBy"],
  createdAt: s.createdAt.toISOString(),
  updatedAt: s.updatedAt,
  version: s.version,
});

export const scheduleRunsJson = (page: PageResult<ScheduleRun>): ScheduleRunsPage => ({
  runs: page.items.map(scheduleRunJson),
  nextCursor: page.nextCursor,
});

/** One schedule with its newest run. */
export const scheduleWithLastRun = async (
  svc: Pick<SchedulerService, "runs">,
  s: Schedule,
): Promise<ScheduleView> => {
  const page = await svc.runs(s.id, { limit: 1 });
  return scheduleJson(s, page.items[0] ?? null);
};

/** GET /api/schedules and `schedule_list`. */
export const scheduleListJson = async (
  svc: Pick<SchedulerService, "list" | "runs" | "jobKinds">,
): Promise<ScheduleListView> => ({
  schedules: await Promise.all((await svc.list()).map((s) => scheduleWithLastRun(svc, s))),
  jobKinds: svc.jobKinds().map((k) => ({ ...k })),
});
