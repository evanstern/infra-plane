// The eval service (spec 068, D5): the golden sets a deployment offers, and runs of them started by
// an operator. A run is asked through the same Qa service the chat uses (`runGoldenSet`), stored
// as an `eval-run` record that grows as cases are scored, and ends finished, cancelled or failed.
//
// Starting returns at once with the record in state `running`; the run goes on in the background.
// One run at a time: each case costs real model calls, so a second start is refused, not queued.
// The record holds scores and answer ids only, never question or answer text. A run the process
// did not finish (a restart) is closed as failed the next time it is read, since nothing owns it.
// Like the report service it does not audit: the API route audits its own calls.
import {
  EVAL_RUN_SCHEMA_VERSION,
  type EvalJudgeResult,
  type EvalRunList,
  type EvalRunOverride,
  type EvalRunRecord,
  type EvalRunSummary,
  type EvalRunView,
  type EvalSetSummary,
  type EvalTranscriptRecord,
  type EvalTranscriptView,
  type GoldenSet,
} from "@infra-plane/contracts";
import type { Actor } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import { GateError } from "../../domain/plan.js";
import type { LlmProviderPort } from "../../ports/llm-provider.js";
import type { Page, PageResult, RecordStorePort } from "../../ports/record-store.js";
import type { TaskWorldFactory } from "../../ports/task-world.js";
import type { JudgeCalibrationCase } from "../models/judge-calibration.js";
import { measureJudge, rateOfTally } from "../models/judge-check.js";
import type { Qa } from "../qa.js";
import { type EvalRunOptions, runGoldenSet } from "./runner.js";
import { scoreTotals } from "./score.js";
import { scoreTaskTotals } from "./task-score.js";

export type { EvalRunRecord };

/** What starting a run may name beyond the set (spec 176 D4). */
export interface EvalStartOptions {
  /** One role answered by another model for this run only; the role's setting is never written. */
  readonly override?: EvalRunOverride;
  /** The comparison this run belongs to. Only the matrix service holding the lock passes it. */
  readonly matrixId?: string;
}

/** The model service's part in a comparison: answering one role with another model for a run. */
export interface EvalRoleOverrider {
  withRoleOverride<T>(
    role: EvalRunOverride["role"],
    setting: { readonly provider: string; readonly model: string },
    fn: () => Promise<T>,
  ): Promise<T>;
}

export interface EvalService {
  /** The sets on offer, by name. */
  sets(): EvalSetSummary[];
  /** The sets on offer with their cases, for reads that need to know what a case expects. */
  goldenSets(): readonly GoldenSet[];
  /**
   * Starts a run of the named set and returns its record (state `running`) without waiting.
   * Operator only (not-operator); GateError not-found for an unknown set, precheck-failed while
   * another run is going.
   */
  start(actor: Actor, setName: string, opts?: EvalStartOptions): Promise<EvalRunRecord>;
  /**
   * Holds the service for one model comparison (spec 176 D4): no other run starts until `unlock`,
   * so the comparison's runs follow one another. Operator only; precheck-failed while a run goes.
   */
  lock(actor: Actor, matrixId: string): void;
  unlock(matrixId: string): void;
  /** Resolves when the run has ended; at once for a run that is not going. */
  wait(runId: string): Promise<void>;
  /** Newest first; `set` narrows to one set's runs. Throws GateError bad-input for a bad cursor. */
  list(page?: Page, filter?: { readonly set?: string }): Promise<PageResult<EvalRunRecord>>;
  /** Throws GateError not-found. */
  get(id: string): Promise<EvalRunRecord>;
  /** The transcript of one failed task trial (spec 170 D8). Throws GateError not-found. */
  transcript(id: string): Promise<EvalTranscriptRecord>;
  /**
   * Stops a running run and returns its closed record. Operator only; not-found for no such run,
   * precheck-failed for a run that already ended.
   */
  cancel(actor: Actor, id: string): Promise<EvalRunRecord>;
  /**
   * Swaps in a set of the same name (spec 176 D3): a case added to a set file is part of the next
   * run. A set not offered before is added. Not an API; the draft service calls it.
   */
  replaceSet(set: GoldenSet): void;
  /** Resolves when no run is going; for shutdown and tests. */
  idle(): Promise<void>;
}

export interface EvalServiceOptions {
  readonly store: RecordStorePort;
  readonly qa: Qa;
  readonly clock: () => Date;
  readonly sets: readonly GoldenSet[];
  /** Overrides for the runner (concurrency, deadlines); tests shorten them. */
  readonly runOptions?: Pick<EvalRunOptions, "concurrency" | "caseDeadlineMs" | "trialDeadlineMs">;
  /**
   * Builds the isolated world of a task trial (spec 170 D3). Absent: a set's task cases fail with
   * `unsupported`; answer cases are unaffected.
   */
  readonly worlds?: TaskWorldFactory;
  /** Answers a role with another model for one run (the model service). Absent: no comparison. */
  readonly overrides?: EvalRoleOverrider;
  /**
   * What a judge-role run measures besides the set (spec 176 D4): the judge over the calibration
   * cases, through `llm` (the router), under the run's override.
   */
  readonly judge?: {
    readonly cases: readonly JudgeCalibrationCase[];
    readonly llm: LlmProviderPort;
    readonly timeoutMs?: number;
  };
}

const PAGE = 100;
const MAX_PAGES = 100;
const LIST_LIMIT = 50;

export const evalSetSummary = (set: GoldenSet): EvalSetSummary => ({
  name: set.name,
  description: set.description ?? null,
  caseCount: set.cases.length,
});

export const evalRunSummaryView = (r: EvalRunRecord): EvalRunSummary => ({
  runId: r.id,
  set: r.set,
  state: r.state,
  startedAt: r.startedAt,
  finishedAt: r.finishedAt,
  caseCount: r.caseCount,
  totals: r.totals,
  taskTotals: r.taskTotals ?? null,
  // Records written before spec 176 have no comparison fields.
  matrixId: r.matrixId ?? null,
  override: r.override ?? null,
  judgeCheck: r.judgeCheck ?? null,
});

export const evalRunView = (r: EvalRunRecord): EvalRunView => ({
  ...evalRunSummaryView(r),
  cases: r.cases,
  // Records written before spec 170 have no task fields.
  taskCases: r.taskCases ?? [],
});

/** A transcript record as the wire carries it: no version, the time as text. */
export const evalTranscriptView = (r: EvalTranscriptRecord): EvalTranscriptView => {
  const { createdAt, version: _version, ...rest } = r;
  return { ...rest, createdAt: createdAt.toISOString() };
};

export const evalRunListView = (page: PageResult<EvalRunRecord>): EvalRunList => ({
  runs: page.items.map(evalRunSummaryView),
  nextCursor: page.nextCursor,
});

interface Active {
  readonly controller: AbortController;
  readonly done: Promise<void>;
}

export const createEvalService = (opts: EvalServiceOptions): EvalService => {
  const { store, clock, qa } = opts;
  const byName = new Map(opts.sets.map((s) => [s.name, s]));
  const active = new Map<string, Active>();
  /** The comparison holding the service, if any (spec 176 D4). */
  let locked: string | null = null;

  const requireOperator = (actor: Actor, what: string): void => {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", `only an operator can ${what}`);
    }
  };

  const load = async (id: string): Promise<EvalRunRecord> => {
    const r = await store.get<EvalRunRecord>("eval-run", id);
    if (!r) throw new GateError("not-found", `no such eval run: ${id}`);
    return r;
  };

  /** Writes `next` over `prev`; the version counts every write of the record. */
  const write = async (prev: EvalRunRecord, patch: Partial<EvalRunRecord>) => {
    const next: EvalRunRecord = { ...prev, ...patch, version: prev.version + 1 };
    await store.compareAndSet("eval-run", prev.id, prev.version, next);
    return next;
  };

  /** A run no live task owns was cut off by a restart: close it as failed. */
  const reconcile = async (r: EvalRunRecord): Promise<EvalRunRecord> => {
    if (r.state !== "running" || active.has(r.id)) return r;
    try {
      return await write(r, {
        state: "failed",
        finishedAt: clock().toISOString(),
        totals: r.cases.length > 0 ? scoreTotals(r.cases) : null,
        ...((r.taskCases ?? []).length > 0 ? { taskTotals: scoreTaskTotals(r.taskCases) } : {}),
      });
    } catch {
      // Another reader closed it first; read what it wrote.
      return load(r.id);
    }
  };

  const all = async (set?: string): Promise<EvalRunRecord[]> => {
    const out: EvalRunRecord[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<EvalRunRecord>(
        "eval-run",
        set === undefined ? {} : { where: { set } },
        { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
      );
      out.push(...res.items);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return out.sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1),
    );
  };

  const run = async (
    actor: Actor,
    set: GoldenSet,
    first: EvalRunRecord,
    controller: AbortController,
  ): Promise<void> => {
    let current = first;
    // Case scores arrive from concurrent workers; the record is written one at a time.
    let chain: Promise<void> = Promise.resolve();
    const override = first.override ?? null;
    /** Runs `fn` with the run's role override, when it has one: scoped to this run's calls. */
    const underOverride = <T>(fn: () => Promise<T>): Promise<T> => {
      if (!override) return fn();
      if (!opts.overrides) throw new GateError("unsupported", "model comparison is not available");
      return opts.overrides.withRoleOverride(override.role, override, fn);
    };
    try {
      const result = await underOverride(() =>
        runGoldenSet(
          { qa, store, actor, clock, worlds: opts.worlds ?? null, runId: first.id },
          set,
          {
            ...opts.runOptions,
            signal: controller.signal,
            onCase: (score) => {
              chain = chain.then(async () => {
                current = await write(current, { cases: [...current.cases, score] });
              });
              chain.catch(() => undefined);
            },
            onTaskCase: (score) => {
              chain = chain.then(async () => {
                current = await write(current, {
                  taskCases: [...(current.taskCases ?? []), score],
                });
              });
              chain.catch(() => undefined);
            },
          },
        ),
      );
      await chain.catch(() => undefined);
      // A judge-role comparison also measures the judge over the calibration cases (spec 176 D2).
      const judgeCheck: EvalJudgeResult | null =
        override?.role === "judge" && result.state === "finished" && opts.judge
          ? await underOverride(async () => {
              const j = opts.judge as NonNullable<typeof opts.judge>;
              const tally = await measureJudge({
                cases: j.cases,
                llm: j.llm,
                deadline: new Date(clock().getTime() + (j.timeoutMs ?? 120_000)),
              });
              return {
                tpr: rateOfTally(tally.unsupported),
                tnr: rateOfTally(tally.supported),
                unparsed: tally.unsupported.parse + tally.supported.parse,
              };
            }).catch(() => null)
          : null;
      await write(current, {
        state: result.state,
        finishedAt: result.finishedAt,
        cases: result.cases,
        totals: result.totals,
        taskCases: result.taskCases,
        taskTotals: result.taskCases.length > 0 ? result.taskTotals : null,
        ...(judgeCheck ? { judgeCheck } : {}),
      });
    } catch {
      await chain.catch(() => undefined);
      await write(current, {
        state: "failed",
        finishedAt: clock().toISOString(),
        totals: current.cases.length > 0 ? scoreTotals(current.cases) : null,
        ...((current.taskCases ?? []).length > 0
          ? { taskTotals: scoreTaskTotals(current.taskCases) }
          : {}),
      }).catch(() => undefined);
    }
  };

  return {
    sets: () => [...byName.values()].map(evalSetSummary),
    goldenSets: () => [...byName.values()],
    replaceSet(set) {
      byName.set(set.name, set);
    },

    async start(actor, setName, startOpts = {}) {
      requireOperator(actor, "start an eval run");
      const set = byName.get(setName);
      if (!set) throw new GateError("not-found", `no such eval set: ${setName}`);
      if (locked !== null && startOpts.matrixId !== locked) {
        throw new GateError(
          "precheck-failed",
          "a model comparison is going; wait for it or cancel it",
        );
      }
      if (active.size > 0) {
        throw new GateError("precheck-failed", "an eval run is already going; wait or cancel it");
      }
      if (startOpts.override && !opts.overrides) {
        throw new GateError("unsupported", "model comparison is not available");
      }
      const now = clock();
      const record: EvalRunRecord = {
        id: newId("eval-run"),
        version: 1,
        createdAt: now,
        schema: EVAL_RUN_SCHEMA_VERSION,
        set: set.name,
        actor,
        state: "running",
        startedAt: now.toISOString(),
        finishedAt: null,
        caseCount: set.cases.length,
        cases: [],
        totals: null,
        taskCases: [],
        taskTotals: null,
        matrixId: startOpts.matrixId ?? null,
        override: startOpts.override ?? null,
        judgeCheck: null,
      };
      // Registered before the first await, so a second start sees this one.
      const controller = new AbortController();
      let release: () => void = () => undefined;
      const done = new Promise<void>((resolve) => {
        release = resolve;
      });
      active.set(record.id, { controller, done });
      try {
        await store.put("eval-run", record);
      } catch (err) {
        active.delete(record.id);
        release();
        throw err;
      }
      void run(actor, set, record, controller).finally(() => {
        active.delete(record.id);
        release();
      });
      return record;
    },

    async list(page, filter = {}) {
      const limit = Math.min(Math.max(1, page?.limit ?? LIST_LIMIT), PAGE);
      const offset = page?.cursor === undefined ? 0 : Number.parseInt(page.cursor, 10);
      if (!Number.isInteger(offset) || offset < 0) {
        throw new GateError("bad-input", "the cursor is not valid");
      }
      const runs = await all(filter.set);
      const items = await Promise.all(runs.slice(offset, offset + limit).map(reconcile));
      return {
        items,
        nextCursor: offset + limit < runs.length ? String(offset + limit) : null,
      };
    },

    async get(id) {
      return reconcile(await load(id));
    },

    async transcript(id) {
      const r = await store.get<EvalTranscriptRecord>("eval-transcript", id);
      if (!r) throw new GateError("not-found", `no such eval transcript: ${id}`);
      return r;
    },

    async cancel(actor, id) {
      requireOperator(actor, "cancel an eval run");
      const r = await reconcile(await load(id));
      const live = active.get(id);
      if (r.state !== "running" || !live) {
        throw new GateError("precheck-failed", "the eval run has already ended");
      }
      live.controller.abort();
      await live.done;
      return load(id);
    },

    lock(actor, matrixId) {
      requireOperator(actor, "start a model comparison");
      if (locked !== null || active.size > 0) {
        throw new GateError(
          "precheck-failed",
          "an eval run or a comparison is already going; wait or cancel it",
        );
      }
      locked = matrixId;
    },

    unlock(matrixId) {
      if (locked === matrixId) locked = null;
    },

    async wait(runId) {
      await active.get(runId)?.done;
    },

    async idle() {
      await Promise.all([...active.values()].map((a) => a.done));
    },
  };
};
