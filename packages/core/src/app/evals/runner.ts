// The eval runner (spec 068, D3): asks each golden case through the same Qa service the chat
// uses, waits for the level-3 judge to settle, reads the answer record and scores it. No special
// answer path: a case is a `claim` and a `run`, tagged `eval` so its conversation never lists in
// Ask history (see `QaReview.listConversations`).
//
// Bounded: `concurrency` cases at once (default 2), one deadline per case, and cancel through an
// AbortSignal. A case that overruns or is cancelled is scored as a failure and the run goes on;
// cancel also stops cases not yet started. `clock` times the turn, so tests inject one.
import type {
  ErrorCode,
  EvalCaseScore,
  EvalTotals,
  GoldenCase,
  GoldenSet,
} from "@infra-plane/contracts";
import type { Actor } from "../../domain/audit.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import { isQaError, type Qa, type TurnResult } from "../qa.js";
import { getAnswerRecord } from "../qa-records.js";
import { type CaseObservation, scoreCase, scoreTotals } from "./score.js";

export const EVAL_CONCURRENCY = 2;
/** One case: the answer (up to 120 s) and the judge (up to 45 s), with some room. */
export const EVAL_CASE_DEADLINE_MS = 180_000;

export interface EvalRunnerDeps {
  readonly qa: Qa;
  /** The store the Qa service writes to; the runner only reads answer records from it. */
  readonly store: RecordStorePort;
  /** Who asks. The runner starts the turns as this actor. */
  readonly actor: Actor;
  readonly clock?: () => Date;
}

export interface EvalRunOptions {
  readonly concurrency?: number;
  readonly caseDeadlineMs?: number;
  readonly signal?: AbortSignal;
  /** Called as each case is scored, in completion order. */
  readonly onCase?: (score: EvalCaseScore) => void;
}

export interface EvalRunResult {
  /** `cancelled` when the signal fired before every case was scored. */
  readonly state: "finished" | "cancelled";
  readonly startedAt: string;
  readonly finishedAt: string;
  /** The cases scored, in the set's order. A cancelled run leaves out cases it never started. */
  readonly cases: EvalCaseScore[];
  readonly totals: EvalTotals;
}

type Stopped = { readonly stopped: "timeout" | "cancelled" };

/** Resolves with `Stopped` at the deadline or on abort; clears its timer and listener when done. */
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

const runCase = async (
  deps: EvalRunnerDeps,
  c: GoldenCase,
  deadlineMs: number,
  signal: AbortSignal | undefined,
): Promise<EvalCaseScore> => {
  const clock = deps.clock ?? (() => new Date());
  const t0 = clock().getTime();
  let answerId: string | null = null;
  let answerMs: number | null = null;
  let judgeMs: number | null = null;

  const turn = async (): Promise<void> => {
    const claim = await deps.qa.claim(deps.actor, {
      question: c.question,
      conversationId: null,
      tag: "eval",
      // Personal sources are searched only for a case that declares it (spec 071).
      personalSources: c.personalSources === true,
    });
    answerId = claim.answer.id;
    const result: TurnResult = await deps.qa.run(claim);
    const standing = clock().getTime();
    answerMs = standing - t0;
    // The judge ends by itself at its own deadline; the case deadline bounds the whole turn.
    await result.level3;
    judgeMs = clock().getTime() - standing;
  };

  const stop = stopper(deadlineMs, signal);
  const work = turn().then(
    () => "done" as const,
    (err: unknown) => ({ failed: codeOf(err) }),
  );
  try {
    const first = await Promise.race([work, stop.promise]);
    const obs = (extra: Partial<CaseObservation> = {}): CaseObservation => ({
      answerId,
      answerMs,
      judgeMs,
      ...extra,
    });
    if (first !== "done" && "stopped" in first) {
      // A turn cut off by the case deadline or cancel is scored from whatever the record holds.
      const rec = answerId ? await getAnswerRecord(deps.store, answerId).catch(() => null) : null;
      const code: ErrorCode | null = first.stopped === "timeout" ? "unreachable" : null;
      return scoreCase(
        c,
        rec,
        obs({ failure: { failure: first.stopped === "timeout" ? "timeout" : "cancelled", code } }),
      );
    }
    if (first !== "done") {
      return scoreCase(c, null, obs({ failure: { failure: "error", code: first.failed } }));
    }
    const rec = answerId ? await getAnswerRecord(deps.store, answerId) : null;
    return scoreCase(c, rec, obs());
  } catch (err) {
    return scoreCase(c, null, {
      answerId,
      answerMs,
      judgeMs,
      failure: { failure: "error", code: codeOf(err) },
    });
  } finally {
    stop.dispose();
  }
};

/** Runs every case of `set` and scores it. Never rejects on a case failure. */
export const runGoldenSet = async (
  deps: EvalRunnerDeps,
  set: GoldenSet,
  opts: EvalRunOptions = {},
): Promise<EvalRunResult> => {
  const clock = deps.clock ?? (() => new Date());
  const concurrency = Math.max(1, opts.concurrency ?? EVAL_CONCURRENCY);
  const deadlineMs = opts.caseDeadlineMs ?? EVAL_CASE_DEADLINE_MS;
  const startedAt = clock().toISOString();
  const scored: (EvalCaseScore | undefined)[] = new Array(set.cases.length).fill(undefined);

  let next = 0;
  const worker = async (): Promise<void> => {
    while (!opts.signal?.aborted) {
      const i = next++;
      const c = set.cases[i];
      if (!c) return;
      const score = await runCase(deps, c, deadlineMs, opts.signal);
      scored[i] = score;
      try {
        opts.onCase?.(score);
      } catch {
        // A broken observer must not stop the run.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, set.cases.length) }, worker));

  const cases = scored.filter((s): s is EvalCaseScore => s !== undefined);
  return {
    state:
      cases.length < set.cases.length || cases.some((c) => c.failures.includes("cancelled"))
        ? "cancelled"
        : "finished",
    startedAt,
    finishedAt: clock().toISOString(),
    cases,
    totals: scoreTotals(cases),
  };
};
