// The scheduler service (spec 047 D1, D6): schedules and their runs are `schedule` and
// `schedule-run` records. `tick()` finds the due schedules and claims each slot by advancing
// `nextRunAt` with compare-and-set, so two processes sharing one store never run a slot twice.
//
// Like the Inbox service, this one does not write audit entries: each surface audits its own
// calls (the operation layer, phase 2), so nothing is audited twice. Deleting is a tombstone
// (`deletedAt`) because the record-store port has no delete; a deleted schedule's runs stay.
import type { Actor } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import { GateError } from "../../domain/plan.js";
import { isPortError } from "../../ports/errors.js";
import type { Page, PageResult, RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import { type Cadence, cadenceSchema, nextRunAt } from "./cadence.js";
import type { JobRegistry, JobRow } from "./jobs.js";

export const RUN_STATES = ["pending", "running", "succeeded", "failed", "skipped"] as const;
export type RunState = (typeof RUN_STATES)[number];

export interface Schedule extends StoredRecord {
  readonly updatedAt: string;
  readonly title: string;
  readonly jobKind: string;
  readonly input: unknown;
  readonly cadence: Cadence;
  readonly enabled: boolean;
  /** ISO time of the next slot. */
  readonly nextRunAt: string;
  readonly lastRunId: string | null;
  readonly createdBy: Actor;
  readonly deletedAt: string | null;
}

export interface ScheduleRun extends StoredRecord {
  readonly scheduleId: string;
  readonly jobKind: string;
  readonly state: RunState;
  readonly trigger: "schedule" | "manual";
  /** ISO time of the slot this run answers (the time of the request for a manual run). */
  readonly scheduledFor: string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  /** Milliseconds between the slot and the start; null until the run starts. */
  readonly lateBy: number | null;
  readonly summary: string;
  readonly rows: readonly JobRow[];
  readonly errorCode: "timeout" | "interrupted" | "job-error" | "bad-input" | "unknown-job" | null;
}

export interface CreateScheduleInput {
  readonly title: string;
  readonly jobKind: string;
  readonly input?: unknown;
  readonly cadence: Cadence;
}

export interface UpdateScheduleInput {
  readonly title?: string;
  readonly jobKind?: string;
  readonly input?: unknown;
  readonly cadence?: Cadence;
  /** When given, the update is refused with stale-version unless it matches. */
  readonly version?: number;
}

export interface SchedulerService {
  list(): Promise<Schedule[]>;
  /** Throws GateError not-found. */
  get(id: string): Promise<Schedule>;
  /** Runs of a schedule, newest first (also after the schedule is deleted). */
  runs(scheduleId: string, page?: Page): Promise<PageResult<ScheduleRun>>;
  create(actor: Actor, input: CreateScheduleInput): Promise<Schedule>;
  update(actor: Actor, id: string, input: UpdateScheduleInput): Promise<Schedule>;
  pause(actor: Actor, id: string): Promise<Schedule>;
  /** Also recomputes the next run from now, so a pause never causes a catch-up run. */
  resume(actor: Actor, id: string): Promise<Schedule>;
  delete(actor: Actor, id: string): Promise<void>;
  /**
   * Starts a run at once and returns the started record (state `running`, or `skipped` when the
   * previous run is still going) without waiting for the job. The run ends in the background and
   * records its outcome. Does not move the cadence.
   */
  runNow(actor: Actor, id: string): Promise<ScheduleRun>;
  /** Resolves when every run started by `runNow` has ended and recorded its outcome. */
  idle(): Promise<void>;
  /** Claims and runs every due slot; resolves with the runs once they have ended. */
  tick(): Promise<ScheduleRun[]>;
  /** Closes runs left pending or running by a process that stopped; returns how many. */
  recover(): Promise<number>;
  /** The job kinds a schedule can run, for forms and listings. */
  jobKinds(): readonly {
    readonly id: string;
    readonly title: string;
    readonly effect: "read" | "record";
  }[];
}

export interface SchedulerServiceOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly jobs: JobRegistry;
  /** IANA zone for times of day. */
  readonly timeZone: string;
}

const PAGE = 100;
const MAX_PAGES = 100;
const SKIP_REASON = "skipped: the previous run is still running";

export const createSchedulerService = (opts: SchedulerServiceOptions): SchedulerService => {
  const { store, clock, jobs, timeZone } = opts;

  const queryAll = async <T extends StoredRecord>(
    type: "schedule" | "schedule-run",
    where: Record<string, string | number | boolean | null | readonly string[]>,
  ): Promise<T[]> => {
    const out: T[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<T>(
        type,
        { where },
        { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
      );
      out.push(...res.items);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  const requireActor = (actor: Actor): void => {
    if (actor.kind === "anonymous" || actor.kind === "system") {
      throw new GateError("not-operator", "only an operator or an agent key can change a schedule");
    }
  };

  const load = async (id: string): Promise<Schedule> => {
    const s = await store.get<Schedule>("schedule", id);
    if (!s || s.deletedAt !== null) throw new GateError("not-found", `no such schedule: ${id}`);
    return s;
  };

  const unreachable = (e: unknown): never => {
    if (isPortError(e, "VersionConflict") || isPortError(e, "Exists")) {
      throw new GateError(
        "stale-version",
        "the schedule changed while you were writing; try again",
      );
    }
    if (isPortError(e, "Unreachable")) {
      throw new GateError("unreachable", "record store unreachable; try again");
    }
    throw e;
  };

  const save = async (current: Schedule, next: Schedule): Promise<Schedule> => {
    try {
      await store.compareAndSet("schedule", current.id, current.version, next);
    } catch (e) {
      return unreachable(e);
    }
    return next;
  };

  const validateTitle = (title: unknown): string => {
    if (typeof title !== "string" || title.trim() === "") {
      throw new GateError("bad-input", "title: give the schedule a title");
    }
    if (title.trim().length > 120) {
      throw new GateError("bad-input", "title: at most 120 characters");
    }
    return title.trim();
  };

  const validateCadence = (cadence: unknown): Cadence => {
    const parsed = cadenceSchema.safeParse(cadence);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = ["cadence", ...(issue?.path ?? [])].join(".");
      throw new GateError("bad-input", `${path}: ${issue?.message ?? "not a valid cadence"}`);
    }
    return parsed.data;
  };

  const validateJob = (jobKind: unknown, input: unknown): unknown => {
    const kind = typeof jobKind === "string" ? jobs.get(jobKind) : undefined;
    if (!kind) throw new GateError("bad-input", `jobKind: unknown job kind "${String(jobKind)}"`);
    const parsed = kind.input.safeParse(input ?? {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = ["input", ...(issue?.path ?? [])].join(".");
      throw new GateError("bad-input", `${path}: ${issue?.message ?? "not valid input"}`);
    }
    return parsed.data;
  };

  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

  const hasActiveRun = async (scheduleId: string): Promise<boolean> => {
    const res = await store.query<ScheduleRun>(
      "schedule-run",
      { where: { scheduleId, state: ["pending", "running"] } },
      { limit: 1 },
    );
    return res.items.length > 0;
  };

  /**
   * Starts one slot of a schedule. `started` is the record once it is skipped or running; `done`
   * ends when the job has finished and the outcome is recorded. `runId` is the id the claim reserved.
   */
  const start = async (
    schedule: Schedule,
    trigger: "schedule" | "manual",
    scheduledFor: string,
    runId: string,
    skip: boolean,
  ): Promise<{ started: ScheduleRun; done: Promise<ScheduleRun> }> => {
    const now = clock();
    const base = {
      id: runId,
      version: 1,
      createdAt: now,
      scheduleId: schedule.id,
      jobKind: schedule.jobKind,
      trigger,
      scheduledFor,
      lateBy: null,
      rows: [] as JobRow[],
      errorCode: null,
    };
    if (skip) {
      const run: ScheduleRun = {
        ...base,
        state: "skipped",
        startedAt: null,
        finishedAt: now.toISOString(),
        summary: SKIP_REASON,
      };
      await store.put("schedule-run", run);
      return { started: run, done: Promise.resolve(run) };
    }
    const pending: ScheduleRun = {
      ...base,
      state: "pending",
      startedAt: null,
      finishedAt: null,
      summary: "",
    };
    await store.put("schedule-run", pending);
    const startedAt = clock();
    const running: ScheduleRun = {
      ...pending,
      version: 2,
      state: "running",
      startedAt: startedAt.toISOString(),
      lateBy: Math.max(0, startedAt.getTime() - Date.parse(scheduledFor)),
    };
    await store.compareAndSet("schedule-run", runId, 1, running);

    return { started: running, done: finishRun(schedule, running, startedAt) };
  };

  /** Runs the job of a started run and records its outcome. */
  const finishRun = async (
    schedule: Schedule,
    running: ScheduleRun,
    startedAt: Date,
  ): Promise<ScheduleRun> => {
    const runId = running.id;
    const finish = async (
      state: "succeeded" | "failed",
      summary: string,
      rows: readonly JobRow[],
      errorCode: ScheduleRun["errorCode"],
    ): Promise<ScheduleRun> => {
      const done: ScheduleRun = {
        ...running,
        version: 3,
        state,
        finishedAt: clock().toISOString(),
        summary,
        rows,
        errorCode,
      };
      await store.compareAndSet("schedule-run", runId, 2, done);
      return done;
    };

    const kind = jobs.get(schedule.jobKind);
    if (!kind) return finish("failed", "unknown job kind", [], "unknown-job");
    const parsed = kind.input.safeParse(schedule.input ?? {});
    if (!parsed.success) return finish("failed", "invalid job input", [], "bad-input");

    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = Symbol("timeout");
    const timeout = new Promise<typeof timedOut>((resolve) => {
      timer = setTimeout(() => resolve(timedOut), kind.timeoutMs);
    });
    const job = kind.run(
      {
        ...jobs.context,
        runId,
        now: startedAt,
        deadline: new Date(startedAt.getTime() + kind.timeoutMs),
        signal: abort.signal,
        clock,
      },
      parsed.data,
    );
    job.catch(() => undefined);
    try {
      const result = await Promise.race([job, timeout]);
      if (result === timedOut) {
        abort.abort();
        return await finish("failed", "timed out", [], "timeout");
      }
      return await finish(result.outcome, result.summary, result.rows ?? [], null);
    } catch (e) {
      if (isPortError(e)) throw e;
      // A thrown job keeps its error text out of the record: it may hold a host or a secret.
      return await finish("failed", "the job failed", [], "job-error");
    } finally {
      clearTimeout(timer);
    }
  };

  const background = new Set<Promise<unknown>>();

  /** Best effort: points the schedule at its newest run without moving the cadence. */
  const touchLastRun = async (id: string, runId: string): Promise<void> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await store.get<Schedule>("schedule", id);
      if (!current || current.deletedAt !== null) return;
      try {
        await store.compareAndSet("schedule", id, current.version, {
          ...current,
          version: current.version + 1,
          lastRunId: runId,
        });
        return;
      } catch (e) {
        if (!isPortError(e, "VersionConflict")) throw e;
      }
    }
  };

  return {
    jobKinds: () => jobs.list().map((k) => ({ id: k.id, title: k.title, effect: k.effect })),

    async list() {
      const all = await queryAll<Schedule>("schedule", { deletedAt: null });
      return all.sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
    },

    get: load,

    runs: (scheduleId, page = { limit: 20 }) =>
      store.query<ScheduleRun>("schedule-run", { where: { scheduleId } }, page),

    async create(actor, input) {
      requireActor(actor);
      const title = validateTitle(input.title);
      const cadence = validateCadence(input.cadence);
      const jobInput = validateJob(input.jobKind, input.input);
      const now = clock();
      const schedule: Schedule = {
        id: newId("schedule"),
        version: 1,
        createdAt: now,
        updatedAt: now.toISOString(),
        title,
        jobKind: input.jobKind,
        input: jobInput,
        cadence,
        enabled: true,
        nextRunAt: nextRunAt(cadence, now, timeZone).toISOString(),
        lastRunId: null,
        createdBy: actor,
        deletedAt: null,
      };
      try {
        await store.put("schedule", schedule);
      } catch (e) {
        return unreachable(e);
      }
      return schedule;
    },

    async update(actor, id, input) {
      requireActor(actor);
      const current = await load(id);
      if (input.version !== undefined && input.version !== current.version) {
        throw new GateError("stale-version", "the schedule changed; reload and try again");
      }
      const now = clock();
      const title = input.title !== undefined ? validateTitle(input.title) : current.title;
      const cadence =
        input.cadence !== undefined ? validateCadence(input.cadence) : current.cadence;
      const jobKind = input.jobKind ?? current.jobKind;
      const jobInput =
        input.jobKind !== undefined || input.input !== undefined
          ? validateJob(jobKind, input.input !== undefined ? input.input : current.input)
          : current.input;
      const moved = !same(cadence, current.cadence);
      return save(current, {
        ...current,
        version: current.version + 1,
        updatedAt: now.toISOString(),
        title,
        jobKind,
        input: jobInput,
        cadence,
        nextRunAt: moved ? nextRunAt(cadence, now, timeZone).toISOString() : current.nextRunAt,
      });
    },

    async pause(actor, id) {
      requireActor(actor);
      const current = await load(id);
      if (!current.enabled) return current;
      return save(current, {
        ...current,
        version: current.version + 1,
        updatedAt: clock().toISOString(),
        enabled: false,
      });
    },

    async resume(actor, id) {
      requireActor(actor);
      const current = await load(id);
      if (current.enabled) return current;
      const now = clock();
      return save(current, {
        ...current,
        version: current.version + 1,
        updatedAt: now.toISOString(),
        enabled: true,
        nextRunAt: nextRunAt(current.cadence, now, timeZone).toISOString(),
      });
    },

    async delete(actor, id) {
      requireActor(actor);
      const current = await load(id);
      const now = clock().toISOString();
      await save(current, {
        ...current,
        version: current.version + 1,
        updatedAt: now,
        enabled: false,
        deletedAt: now,
      });
    },

    async runNow(actor, id) {
      requireActor(actor);
      const schedule = await load(id);
      const runId = newId("schedule-run");
      const skip = await hasActiveRun(id);
      if (!skip) await touchLastRun(id, runId);
      const { started, done } = await start(schedule, "manual", clock().toISOString(), runId, skip);
      // The caller does not wait for the job. A failure to record the outcome leaves the run
      // `running`; the next start's recovery closes it as interrupted.
      const tracked = done.catch(() => undefined).finally(() => background.delete(tracked));
      background.add(tracked);
      return started;
    },

    async idle() {
      while (background.size > 0) await Promise.all([...background]);
    },

    async tick() {
      const now = clock();
      const due = (await queryAll<Schedule>("schedule", { enabled: true, deletedAt: null })).filter(
        (s) => Date.parse(s.nextRunAt) <= now.getTime(),
      );
      const runs = await Promise.all(
        due.map(async (schedule): Promise<ScheduleRun | null> => {
          const runId = newId("schedule-run");
          const skip = await hasActiveRun(schedule.id);
          try {
            // The claim: whoever advances nextRunAt owns this slot. Catch-up runs once, because
            // the next slot is computed from now, not from the missed one.
            await store.compareAndSet("schedule", schedule.id, schedule.version, {
              ...schedule,
              version: schedule.version + 1,
              updatedAt: now.toISOString(),
              nextRunAt: nextRunAt(schedule.cadence, now, timeZone).toISOString(),
              lastRunId: skip ? schedule.lastRunId : runId,
            });
          } catch (e) {
            if (isPortError(e, "VersionConflict")) return null;
            throw e;
          }
          const { done } = await start(schedule, "schedule", schedule.nextRunAt, runId, skip);
          return done;
        }),
      );
      return runs.filter((r): r is ScheduleRun => r !== null);
    },

    async recover() {
      const stuck = await queryAll<ScheduleRun>("schedule-run", { state: ["pending", "running"] });
      let closed = 0;
      for (const run of stuck) {
        try {
          await store.compareAndSet("schedule-run", run.id, run.version, {
            ...run,
            version: run.version + 1,
            state: "failed",
            finishedAt: clock().toISOString(),
            summary: "interrupted by a restart",
            errorCode: "interrupted",
          });
          closed++;
        } catch (e) {
          if (!isPortError(e, "VersionConflict")) throw e;
        }
      }
      return closed;
    },
  };
};
