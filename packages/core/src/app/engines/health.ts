// An engine's health, read from its recorded calls only (spec 085): the streak behind the
// `unreachable` state, the 48-cell reachability strip, the per-call-type rows and the state
// changes the timeline shows. Pure: callers pass the calls (newest first) and the clock.
import type {
  EngineHealth,
  EngineOp,
  EngineUnreachable,
  HealthCell,
  HealthCellState,
  HealthRow,
} from "@infra-plane/contracts";
import { ENGINE_CALL_RING, type EngineCallRecord } from "./records.js";
import { deriveEngineState, type EngineStateRules } from "./state.js";

const HALF_HOUR_MS = 30 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const HEALTH_CELLS = 48;

const at = (c: EngineCallRecord): number => Date.parse(c.at);

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

const searchesOf = (calls: readonly EngineCallRecord[]): EngineCallRecord[] =>
  calls.filter((c) => c.op === "search");

/**
 * The streak behind an `unreachable` state: how many searches in a row failed or timed out
 * (all of them, not only the limit), when the first of them was made, the newest error code and
 * the last search that answered. Null when the newest search answered or none exists. The caller
 * has already derived `unreachable`; this only reads the facts.
 */
export const streakOf = (
  calls: readonly EngineCallRecord[],
  rules: EngineStateRules,
): EngineUnreachable | null => {
  const searches = searchesOf(calls);
  let failures = 0;
  while (failures < searches.length && (searches[failures] as EngineCallRecord).outcome !== "ok") {
    failures += 1;
  }
  if (failures < rules.unreachableAfter || failures === 0) return null;
  const first = searches[failures - 1] as EngineCallRecord;
  const newest = searches[0] as EngineCallRecord;
  const answered = searches[failures];
  return {
    since: first.at,
    failuresInRow: failures,
    error: newest.error ?? "error",
    lastAnsweredAt: answered ? answered.at : null,
  };
};

/** Half-hours are the clock's, in UTC: the cell holding `now` is the last. */
const cellStarts = (now: Date): number[] => {
  const end = Math.floor(now.getTime() / HALF_HOUR_MS) * HALF_HOUR_MS + HALF_HOUR_MS;
  return Array.from({ length: HEALTH_CELLS }, (_, i) => end - (HEALTH_CELLS - i) * HALF_HOUR_MS);
};

const classify = (searches: readonly EngineCallRecord[], slowLimitMs: number): HealthCellState => {
  if (searches.length === 0) return "no-calls";
  const answered = searches.filter((s) => s.outcome === "ok");
  if (answered.length === 0) return "failed";
  return median(answered.map((s) => s.ms)) > slowLimitMs ? "slow" : "answered";
};

export interface HealthInput {
  readonly engine: string;
  readonly calls: readonly EngineCallRecord[];
  readonly now: Date;
  readonly deadlineMs: number;
  readonly rules: EngineStateRules;
  /** `capabilities().currentVersion`: the version row is drawn only for such an engine. */
  readonly currentVersion: boolean;
}

export const buildHealth = (input: HealthInput): EngineHealth => {
  const { calls, now, deadlineMs, rules } = input;
  const searches = searchesOf(calls);
  const slowLimitMs = Math.round(deadlineMs * rules.slowFraction);
  const starts = cellStarts(now);
  const windowStart = starts[0] as number;
  const windowEnd = (starts[HEALTH_CELLS - 1] as number) + HALF_HOUR_MS;

  const oldest = calls.reduce<number | null>(
    (min, c) => (min === null || at(c) < min ? at(c) : min),
    null,
  );
  // The ring keeps the newest calls: once it is full, what was before its oldest call is gone.
  const countingFrom =
    calls.length >= ENGINE_CALL_RING && oldest !== null && oldest > windowStart
      ? new Date(oldest).toISOString()
      : null;

  const cells: HealthCell[] = starts.map((start) => {
    const inCell = searches.filter((s) => at(s) >= start && at(s) < start + HALF_HOUR_MS);
    return {
      start: new Date(start).toISOString(),
      state: classify(inCell, slowLimitMs),
      searches: inCell.length,
      failures: inCell.filter((s) => s.outcome !== "ok").length,
    };
  });

  const dayStart = now.getTime() - DAY_MS;
  const ops: EngineOp[] = input.currentVersion
    ? ["search", "fetch", "version"]
    : ["search", "fetch"];
  const rows: HealthRow[] = ops.map((op) => {
    const ofOp = calls.filter((c) => c.op === op);
    const inDay = ofOp.filter((c) => at(c) >= dayStart);
    const newest = ofOp[0];
    return {
      op,
      newest: newest ? { outcome: newest.outcome, at: newest.at } : null,
      calls: inDay.length,
      failures: inDay.filter((c) => c.outcome !== "ok").length,
    };
  });

  const state = deriveEngineState(searches, deadlineMs, rules);
  return {
    engine: input.engine,
    state,
    windowStart: new Date(windowStart).toISOString(),
    windowEnd: new Date(windowEnd).toISOString(),
    countingFrom,
    cells,
    slowLimitMs,
    rows,
    unreachable: state === "unreachable" ? streakOf(calls, rules) : null,
  };
};

/** One state change of an engine, read from its recorded searches (spec 085 D6). */
export interface EngineTransition {
  readonly engine: string;
  readonly at: string;
  readonly kind: "engine.unreachable" | "engine.recovered" | "engine.slow" | "engine.slow-cleared";
  /** Sequence number of the search that caused it; makes the event id stable. */
  readonly seq: number;
  /** The failures in a row at that moment (for unreachable), else null. */
  readonly failuresInRow: number | null;
}

/**
 * Replays the engine's searches oldest first and reports each time the derived state crossed a
 * line: "became unreachable" at the search that completed the streak, "answering again" at the
 * first answered search after it, "became slow" and "no longer slow" likewise. The state at each
 * step is the one `deriveEngineState` gives for the searches up to that step, so the events
 * agree with the state the pages show.
 */
export const engineTransitions = (
  engine: string,
  calls: readonly EngineCallRecord[],
  deadlineMs: number,
  rules: EngineStateRules,
): EngineTransition[] => {
  const searches = searchesOf(calls)
    .slice()
    .sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
  const out: EngineTransition[] = [];
  let prev = "not-searched";
  for (let i = 0; i < searches.length; i++) {
    const call = searches[i] as EngineCallRecord;
    const newestFirst = searches
      .slice(Math.max(0, i - Math.max(rules.slowWindow, rules.unreachableAfter) + 1), i + 1)
      .reverse();
    const state = deriveEngineState(newestFirst, deadlineMs, rules);
    if (state !== prev) {
      const push = (kind: EngineTransition["kind"], failuresInRow: number | null = null) =>
        out.push({ engine, at: call.at, kind, seq: call.seq, failuresInRow });
      if (state === "unreachable") push("engine.unreachable", rules.unreachableAfter);
      else {
        if (prev === "unreachable") push("engine.recovered");
        if (state === "slow") push("engine.slow");
        else if (prev === "slow") push("engine.slow-cleared");
      }
    }
    prev = state;
  }
  return out;
};
