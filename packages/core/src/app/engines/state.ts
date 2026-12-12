// An engine's state and latency, derived from its recorded search calls (spec 082 D3). Never
// stored: a deploy that resets nothing resets no state, because the calls are in the record store.
import type { EngineOutcome, EngineState } from "@infra-plane/contracts";

/**
 * The two limits of the state (the operator's answer to SPEC 17 Q14). They live in one object so
 * TASK-139 can make them settings; this card only shows the state.
 */
export interface EngineStateRules {
  /** The last N searches all failed or timed out: `unreachable`. */
  readonly unreachableAfter: number;
  /** The median of the last `slowWindow` searches over this fraction of the deadline: `slow`. */
  readonly slowFraction: number;
  readonly slowWindow: number;
}

export const DEFAULT_ENGINE_STATE_RULES: EngineStateRules = {
  unreachableAfter: 3,
  slowFraction: 0.5,
  slowWindow: 10,
};

export interface SearchSample {
  readonly outcome: EngineOutcome;
  readonly ms: number;
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

/**
 * `searches` is the engine's recorded searches, newest first. `deadlineMs` is the engine's search
 * deadline. `not-searched` before any search; `unreachable` when the last `unreachableAfter`
 * searches all failed or timed out; `slow` when the median of the last `slowWindow` searches is
 * over `slowFraction` of the deadline; else `reachable`.
 */
export const deriveEngineState = (
  searches: readonly SearchSample[],
  deadlineMs: number,
  rules: EngineStateRules = DEFAULT_ENGINE_STATE_RULES,
): EngineState => {
  if (searches.length === 0) return "not-searched";
  const last = searches.slice(0, rules.unreachableAfter);
  if (last.length >= rules.unreachableAfter && last.every((s) => s.outcome !== "ok")) {
    return "unreachable";
  }
  const window = searches.slice(0, rules.slowWindow);
  if (median(window.map((s) => s.ms)) > deadlineMs * rules.slowFraction) return "slow";
  return "reachable";
};

/** Median and 95th percentile (nearest rank) of the milliseconds; null for none. */
export const latencyOf = (
  values: readonly number[],
): { readonly medianMs: number | null; readonly p95Ms: number | null } => {
  if (values.length === 0) return { medianMs: null, p95Ms: null };
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil(0.95 * sorted.length));
  return { medianMs: Math.round(median(sorted)), p95Ms: Math.round(sorted[rank - 1] as number) };
};
