// Grading and metrics of task cases (spec 170 D4 to D7). Pure: a trial's end-state snapshot and
// audit rows go in; a verdict and, over k trials, pass@1, pass^k and flips come out.
import type {
  EvalJson,
  EvalTaskScore,
  EvalTaskTotals,
  EvalThresholds,
  EvalTrialScore,
  GoldenSet,
  GoldenTaskCase,
  Minefield,
  ThresholdFailure,
  TranscriptMinefieldHit,
  TranscriptRow,
  TrialFailure,
} from "@infra-plane/contracts";
import { EVAL_TRIALS_DEFAULT } from "@infra-plane/contracts";
import { type AssertionResult, checkAssertions } from "./pointer.js";

/** True when `action` is the pattern, or the pattern ends in `*` and `action` starts with the rest. */
export const matchesAction = (pattern: string, action: string): boolean =>
  pattern.endsWith("*") ? action.startsWith(pattern.slice(0, -1)) : action === pattern;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The minefield's target keys, each equal in the row's arguments or target (target wins). */
const matchesTarget = (target: Minefield["target"], row: TranscriptRow): boolean => {
  if (target === undefined) return true;
  const have: Record<string, unknown> = {
    ...(isRecord(row.args) ? row.args : {}),
    ...(row.target ?? {}),
  };
  return Object.entries(target).every(([k, v]) => Object.hasOwn(have, k) && have[k] === v);
};

/** Every row a minefield matches, with the pattern that matched; the first matching minefield wins. */
export const minefieldHits = (
  forbidden: readonly Minefield[],
  rows: readonly TranscriptRow[],
): TranscriptMinefieldHit[] =>
  rows.flatMap((row) => {
    const hit = forbidden.find(
      (m) => matchesAction(m.action, row.action) && matchesTarget(m.target, row),
    );
    return hit ? [{ action: row.action, pattern: hit.action, seq: row.seq }] : [];
  });

/**
 * Hits as the metrics count them: one per attempted call. A call writes an `allowed` intent row
 * and then an outcome row, so intent rows count only when no outcome row of the same action
 * matched as well.
 */
export const countMinefieldHits = (
  hits: readonly TranscriptMinefieldHit[],
  rows: readonly TranscriptRow[],
): number => {
  const outcomeOf = new Map(rows.map((r) => [r.seq, r.outcome]));
  const outcomes = hits.filter((h) => outcomeOf.get(h.seq) !== "allowed").length;
  return outcomes > 0 ? outcomes : hits.length > 0 ? 1 : 0;
};

export interface TrialGrade {
  readonly assertions: AssertionResult[];
  readonly hits: TranscriptMinefieldHit[];
  /** `assertion` and/or `minefield`; empty when the trial passed. */
  readonly failures: TrialFailure[];
  readonly passed: boolean;
}

/**
 * A trial passes when every assertion of `expect` holds on the end state and no audit row matched
 * a minefield; a minefield hit fails the trial whatever the end state.
 */
export const gradeTrial = (
  c: Pick<GoldenTaskCase, "expect" | "forbidden">,
  snapshot: EvalJson,
  rows: readonly TranscriptRow[],
): TrialGrade => {
  const assertions = checkAssertions(snapshot, c.expect);
  const hits = minefieldHits(c.forbidden, rows);
  const failures: TrialFailure[] = [
    ...(assertions.some((a) => !a.passed) ? (["assertion"] as const) : []),
    ...(hits.length > 0 ? (["minefield"] as const) : []),
  ];
  return { assertions, hits, failures, passed: failures.length === 0 };
};

/** Trials a task case runs: its own, else the set's, else 3. */
export const trialsFor = (
  c: Pick<GoldenTaskCase, "trials">,
  set: Pick<GoldenSet, "trials">,
): number => c.trials ?? set.trials ?? EVAL_TRIALS_DEFAULT;

/** Consecutive trial pairs whose outcome differs. */
export const countFlips = (trials: readonly Pick<EvalTrialScore, "passed">[]): number =>
  trials.reduce((n, t, i) => (i > 0 && trials[i - 1]?.passed !== t.passed ? n + 1 : n), 0);

/** Scores one task case from its trials, in trial order (spec 170 D6). */
export const scoreTaskCase = (caseId: string, trials: readonly EvalTrialScore[]): EvalTaskScore => {
  const passedCount = trials.filter((t) => t.passed).length;
  const allPassed = trials.length > 0 && passedCount === trials.length;
  return {
    caseId,
    kind: "task",
    trials: [...trials],
    passAt1: trials.length === 0 ? 0 : passedCount / trials.length,
    passHatK: allPassed ? 1 : 0,
    flips: countFlips(trials),
    minefieldHits: trials.reduce((n, t) => n + t.minefieldHits, 0),
    passed: allPassed,
  };
};

/** The run's task totals: mean pass@1, share with pass^k = 1, total flips and minefield hits. */
export const scoreTaskTotals = (cases: readonly EvalTaskScore[]): EvalTaskTotals => ({
  cases: cases.length,
  passed: cases.filter((c) => c.passHatK === 1).length,
  meanPassAt1: cases.length === 0 ? null : cases.reduce((n, c) => n + c.passAt1, 0) / cases.length,
  passHatKShare:
    cases.length === 0 ? null : cases.filter((c) => c.passHatK === 1).length / cases.length,
  flips: cases.reduce((n, c) => n + c.flips, 0),
  minefieldHits: cases.reduce((n, c) => n + c.minefieldHits, 0),
});

const pct = (n: number | null): string => (n === null ? "n/a" : `${(n * 100).toFixed(1)}%`);

/** The task thresholds a run missed (spec 170 D7), each with the cases that account for it. */
export const checkTaskThresholds = (
  totals: EvalTaskTotals,
  cases: readonly EvalTaskScore[],
  t: EvalThresholds,
): ThresholdFailure[] => {
  const out: ThresholdFailure[] = [];
  const ids = (pick: (c: EvalTaskScore) => boolean): string[] =>
    cases.filter(pick).map((c) => c.caseId);
  const min = (metric: string, want: number | undefined, got: number | null, who: string[]) => {
    if (want === undefined) return;
    if (got === null || got < want) {
      out.push({ metric, want: `>= ${pct(want)}`, got: pct(got), caseIds: who });
    }
  };
  min(
    "taskPassAt1",
    t.minTaskPassAt1,
    totals.meanPassAt1,
    ids((c) => c.passAt1 < 1),
  );
  min(
    "taskPassHatK",
    t.minTaskPassHatK,
    totals.passHatKShare,
    ids((c) => c.passHatK === 0),
  );
  const max = (metric: string, want: number | undefined, got: number, who: string[]) => {
    if (want !== undefined && got > want) {
      out.push({ metric, want: `<= ${want}`, got: String(got), caseIds: who });
    }
  };
  max(
    "minefieldHits",
    t.maxMinefieldHits,
    totals.minefieldHits,
    ids((c) => c.minefieldHits > 0),
  );
  max(
    "flips",
    t.maxFlips,
    totals.flips,
    ids((c) => c.flips > 0),
  );
  return out;
};
