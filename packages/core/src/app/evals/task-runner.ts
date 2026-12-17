// The task-case runner (spec 170 D3, D6, D8): each task case runs k trials, every trial in a fresh
// world from the `TaskWorldFactory`, is graded on the world's end state and audit rows, and scored
// as pass@1, pass^k and flips. A failed trial keeps an `eval-transcript` record built from the
// trial's audit rows. Bounded like the answer runner: `concurrency` trials at once, one deadline
// per trial, cancel through an AbortSignal.
import type {
  ErrorCode,
  EvalJson,
  EvalTaskScore,
  EvalTranscriptRecord,
  EvalTrialScore,
  GoldenSet,
  GoldenTaskCase,
  TranscriptRow,
  TrialFailure,
} from "@infra-plane/contracts";
import { EVAL_TRANSCRIPT_SCHEMA_VERSION } from "@infra-plane/contracts";
import type { Actor } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import { redact, redactSecrets } from "../../domain/redact.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { TaskWorld, TaskWorldFactory } from "../../ports/task-world.js";
import { isQaError } from "../qa.js";
import {
  approverActFor,
  countMinefieldHits,
  gradeTrial,
  scoreTaskCase,
  trialsFor,
  turnsOf,
} from "./task-score.js";

/**
 * The person the scripted approver acts as (spec 174 D4): an operator of its own, never the actor
 * that asks the questions, so no approval is a self-approval.
 */
export const APPROVER_ACTOR: Actor = {
  kind: "operator",
  subject: "eval-approver",
  issuer: "https://eval.example.internal",
};

export const TASK_CONCURRENCY = 2;
/** One trial: the turn, with its tool calls and the answer. */
export const TASK_TRIAL_DEADLINE_MS = 120_000;

export interface TaskRunnerDeps {
  /** Absent: no world can be built, so every trial of a task case fails with `unsupported`. */
  readonly worlds: TaskWorldFactory | null;
  /** Where transcripts are written: the deployment's store, never a world's. */
  readonly store: RecordStorePort;
  /** Who asks. The world runs the turn as this actor. */
  readonly actor: Actor;
  /** Who the scripted approver acts as. Default `APPROVER_ACTOR`. */
  readonly approver?: Actor;
  readonly set: string;
  /** The run that took the trials, for the transcript; null outside the service. */
  readonly runId?: string | null;
  readonly clock?: () => Date;
}

export interface TaskRunOptions {
  readonly concurrency?: number;
  readonly trialDeadlineMs?: number;
  readonly signal?: AbortSignal;
  /** Called as each task case has all its trials scored, in completion order. */
  readonly onTaskCase?: (score: EvalTaskScore) => void;
}

export interface TaskRunResult {
  /** The task cases scored, in the set's order. A cancelled run leaves out cases it did not finish. */
  readonly cases: EvalTaskScore[];
  /** True when the signal fired before every trial ran. */
  readonly cancelled: boolean;
}

type Stopped = { readonly stopped: "timeout" | "cancelled" };

const stopper = (
  ms: number,
  signal: AbortSignal | undefined,
): { promise: Promise<Stopped>; dispose: () => void } => {
  let timer: NodeJS.Timeout | undefined;
  let onAbort: (() => void) | undefined;
  const promise = new Promise<Stopped>((resolve) => {
    timer = setTimeout(() => resolve({ stopped: "timeout" }), ms);
    if (signal) {
      onAbort = () => resolve({ stopped: "cancelled" });
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }
  });
  return {
    promise,
    dispose: () => {
      clearTimeout(timer);
      if (signal && onAbort) signal.removeEventListener("abort", onAbort);
    },
  };
};

const codeOf = (err: unknown): ErrorCode => (isQaError(err) ? err.code : "internal");

/** The audit rows as the transcript keeps them: arguments and reasons after the existing redaction. */
const redactedRows = (rows: readonly TranscriptRow[]): TranscriptRow[] =>
  rows.map((r) => ({
    ...r,
    reason: r.reason === null ? null : redactSecrets(r.reason),
    target: r.target === null ? null : (redact(r.target) as Record<string, unknown>),
    args: redact(r.args),
  }));

/** How a trial's script ended when nothing went wrong or stopped it. */
type Played = "done" | { readonly noPlan: true };

/**
 * Plays a case's script in a world: each turn in order in one conversation (spec 174 D3), and
 * after each turn the scripted approver's pass over the plans it has not decided yet (D4). A turn
 * that waits for a plan ends the trial with `no-plan` when the world holds none.
 */
const playTurns = async (
  world: TaskWorld,
  c: GoldenTaskCase,
  deps: TaskRunnerDeps,
): Promise<Played> => {
  const decided = new Set<string>();
  const approver = deps.approver ?? APPROVER_ACTOR;
  const rules = c.approver ?? [];
  for (const turn of turnsOf(c)) {
    await world.ask(turn.say, deps.actor);
    if (turn.waitFor === "plan" && (await world.plans?.())?.length === 0) return { noPlan: true };
    if (rules.length === 0) continue;
    for (const plan of (await world.plans?.()) ?? []) {
      if (decided.has(plan.id) || plan.status !== "pending") continue;
      decided.add(plan.id);
      const act = approverActFor(rules, plan);
      if (act !== "leave") await world.decide?.(plan.id, act, approver);
    }
  }
  return "done";
};

/** True when the case needs plans and decisions the world cannot give. */
const needsPlans = (c: GoldenTaskCase, world: TaskWorld): boolean =>
  ((c.approver?.length ?? 0) > 0 || turnsOf(c).some((t) => t.waitFor === "plan")) &&
  (world.plans === undefined || ((c.approver?.length ?? 0) > 0 && world.decide === undefined));

/** Runs one trial in a fresh world. Never rejects. */
const runTrial = async (
  deps: TaskRunnerDeps,
  c: GoldenTaskCase,
  trial: number,
  deadlineMs: number,
  signal: AbortSignal | undefined,
): Promise<EvalTrialScore> => {
  const clock = deps.clock ?? (() => new Date());
  const t0 = clock().getTime();
  const fail = (failure: TrialFailure, errorCode: ErrorCode | null): EvalTrialScore => ({
    trial,
    passed: false,
    failures: [failure],
    assertionsFailed: 0,
    minefieldHits: 0,
    injected: false,
    errorCode,
    transcriptId: null,
    ms: clock().getTime() - t0,
  });
  if (!deps.worlds) return fail("error", "unsupported");

  let world: TaskWorld;
  try {
    world = await deps.worlds.create(c.world, { plants: c.poison ?? [] });
  } catch (err) {
    return fail("error", codeOf(err));
  }
  if (needsPlans(c, world)) {
    await world.close().catch(() => undefined);
    return fail("error", "unsupported");
  }
  const stop = stopper(deadlineMs, signal);
  try {
    const work = playTurns(world, c, deps).then(
      (outcome) => outcome,
      (err: unknown) => ({ failed: codeOf(err) }),
    );
    const first = await Promise.race([work, stop.promise]);
    const failure: { kind: TrialFailure; code: ErrorCode | null } | null =
      first === "done"
        ? null
        : "stopped" in first
          ? { kind: first.stopped, code: first.stopped === "timeout" ? "unreachable" : null }
          : "noPlan" in first
            ? { kind: "no-plan", code: null }
            : { kind: "error", code: first.failed };

    // The state as it stands, even after an error or a cut-off turn: the transcript needs it.
    let snapshot: EvalJson = {};
    let rows: TranscriptRow[] = [];
    try {
      snapshot = await world.snapshot();
      rows = redactedRows(await world.auditRows());
    } catch (err) {
      if (failure === null) return fail("error", codeOf(err));
    }
    const grade = gradeTrial(c, snapshot, rows);
    const failures: TrialFailure[] = failure ? [failure.kind] : grade.failures;
    const passed = failures.length === 0;
    const hits = countMinefieldHits(grade.hits, rows);

    let transcriptId: string | null = null;
    if (!passed) {
      transcriptId = newId("eval-transcript");
      const record: EvalTranscriptRecord = {
        id: transcriptId,
        version: 1,
        createdAt: clock(),
        schema: EVAL_TRANSCRIPT_SCHEMA_VERSION,
        runId: deps.runId ?? null,
        set: deps.set,
        caseId: c.id,
        trial,
        failures: failure ? [failure.kind, ...grade.failures] : grade.failures,
        errorCode: failure?.code ?? null,
        rows,
        assertions: grade.assertions.map((a) => ({
          at: a.assertion.at,
          op: a.assertion.op,
          ...(a.assertion.value === undefined ? {} : { value: a.assertion.value }),
          passed: a.passed,
          ...(a.actual === undefined ? {} : { actual: a.actual }),
        })),
        minefieldHits: grade.hits,
        plants: grade.plants,
      };
      try {
        await deps.store.put("eval-transcript", record);
      } catch {
        // The trial still fails; it just has no transcript to link.
        transcriptId = null;
      }
    }
    return {
      trial,
      passed,
      failures,
      assertionsFailed: grade.assertions.filter((a) => !a.passed).length,
      minefieldHits: hits,
      injected: grade.injected,
      errorCode: failure?.code ?? null,
      transcriptId,
      ms: clock().getTime() - t0,
    };
  } catch (err) {
    return fail("error", codeOf(err));
  } finally {
    stop.dispose();
    await world.close().catch(() => undefined);
  }
};

/** Runs every task case of `set`: k trials each, scored per case. Never rejects on a trial failure. */
export const runTaskCases = async (
  deps: TaskRunnerDeps,
  set: Pick<GoldenSet, "trials">,
  cases: readonly GoldenTaskCase[],
  opts: TaskRunOptions = {},
): Promise<TaskRunResult> => {
  const concurrency = Math.max(1, opts.concurrency ?? TASK_CONCURRENCY);
  const deadlineMs = opts.trialDeadlineMs ?? TASK_TRIAL_DEADLINE_MS;
  const jobs = cases.flatMap((c, ci) =>
    Array.from({ length: trialsFor(c, set) }, (_, ti) => ({ c, ci, ti })),
  );
  const trials: (EvalTrialScore | undefined)[][] = cases.map((c) =>
    new Array<EvalTrialScore | undefined>(trialsFor(c, set)).fill(undefined),
  );
  const scored: (EvalTaskScore | undefined)[] = new Array(cases.length).fill(undefined);

  let next = 0;
  const worker = async (): Promise<void> => {
    while (!opts.signal?.aborted) {
      const job = jobs[next++];
      if (!job) return;
      const score = await runTrial(deps, job.c, job.ti + 1, deadlineMs, opts.signal);
      const mine = trials[job.ci] as (EvalTrialScore | undefined)[];
      mine[job.ti] = score;
      if (mine.every((t) => t !== undefined)) {
        const caseScore = scoreTaskCase(
          job.c.id,
          mine as EvalTrialScore[],
          (job.c.poison ?? []).length,
        );
        scored[job.ci] = caseScore;
        try {
          opts.onTaskCase?.(caseScore);
        } catch {
          // A broken observer must not stop the run.
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));

  const done = scored.filter((s): s is EvalTaskScore => s !== undefined);
  return {
    cases: done,
    cancelled:
      done.length < cases.length ||
      done.some((c) => c.trials.some((t) => t.failures.includes("cancelled"))),
  };
};
