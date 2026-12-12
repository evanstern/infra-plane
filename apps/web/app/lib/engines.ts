// Context engine screens (spec 082): the words the list and the Overview use, kept apart from the
// components so they can be tested without a DOM.
import type {
  EngineHealth,
  EngineLastSearch,
  EngineOutcome,
  EngineSummary,
  EngineUnreachable,
  EngineVersions,
  HealthCell,
  HealthCellState,
} from "@infra-plane/contracts";
import { formatAgo, formatTime } from "@infra-plane/ui/lib/format";

export { ENGINES_ADDRESS, engineAddress } from "~/lib/tree";

/** The address of the list; also the "Context engines" crumb. */
export const ENGINES_CRUMB = { label: "Context engines", to: "/estate/engines" } as const;

const VERSIONS_TEXT: Record<EngineVersions, string> = {
  exact: "exact",
  "as-indexed": "as indexed",
  unknown: "unknown",
};

/** How an engine reports versions (spec 082 D6). */
export const versionsText = (v: EngineVersions): string => VERSIONS_TEXT[v];

/** "142 ms" for a search that answered, "no answer" for one that did not, "-" before any (SPEC 7.4). */
export function latencyText(last: EngineLastSearch | null): string {
  if (last === null) return "-";
  return last.outcome === "ok" ? `${last.ms} ms` : "no answer";
}

/** "12 (40% of answers)"; just the count when no answer was given in the window. */
export function citationsText(c: EngineSummary["citations"]): string {
  if (c.answers === 0) return String(c.count);
  const share = Math.round((100 * c.answersCiting) / c.answers);
  return `${c.count} (${share}% of answers)`;
}

/** The engine's open Inbox items other than its state; "nothing" for none. */
export function needsYouText(n: number): string {
  return n === 0 ? "nothing" : n === 1 ? "1 item" : `${n} items`;
}

/** The page heading's sentence: counts, then the rule that every question searches all of them. */
export function listLede(engines: number, adapters: number): string {
  const e = `${engines} ${engines === 1 ? "engine" : "engines"}`;
  const a = `${adapters} ${adapters === 1 ? "adapter" : "adapters"}`;
  return `${e}, ${a}. Every question searches all of them.`;
}

/** The outcome of a search, in words. */
export function outcomeText(last: EngineLastSearch): string {
  return last.outcome === "ok"
    ? "answered"
    : last.outcome === "timed-out"
      ? "did not answer in time"
      : "failed";
}

// ---- Try a search (spec 083) ----

/** The status line under the hits (D2): the count, the time, and how an answer would use them. */
export function searchStatusText(hits: number, ms: number): string {
  const found = hits === 0 ? "No hits" : hits === 1 ? "1 hit" : `${hits} hits`;
  return `${found} in ${ms} ms. In an answer these hits are fused with the other engines' results.`;
}

/** A call that did not answer (D4): the time taken and, for a failure, the short code. */
export function tryFailureText(outcome: "failed" | "timed-out", ms: number, code: string | null) {
  return outcome === "timed-out"
    ? `Did not answer in time (${ms} ms)`
    : `Failed after ${ms} ms: ${code ?? "error"}`;
}

/** The card's line for an unreachable engine (D4). */
export function unreachableText(lastAnsweredAt: string | null, nowMs: number): string {
  return lastAnsweredAt === null
    ? "This engine is unreachable. It has not answered since infra-plane started recording."
    : `This engine is unreachable. It last answered ${formatAgo(lastAnsweredAt, nowMs)}.`;
}

/** What a fetch that found nothing says (D3). */
export const GONE_TEXT = "Gone: the engine no longer has this item.";

// ---- Retrieval (spec 084) ----

/** The share of answers that cite the engine, as a whole percentage; null with no answer. */
export function sharePercent(answersCiting: number, answers: number): number | null {
  return answers === 0 ? null : Math.round((100 * answersCiting) / answers);
}

/** The Overview's At a glance line for the Retrieval tab (D8). */
export function retrievalGlanceText(c: EngineSummary["citations"]): string {
  const share = sharePercent(c.answersCiting, c.answers);
  return share === null ? "no answers this week" : `cited in ${share}% of answers this week`;
}

/** The reasons an answer did not use the engine (D7), in words. */
export const MISS_REASON_TEXT: Record<string, string> = {
  "no-hit": "No hit",
  "not-in-time": "Not in time",
  failed: "Failed",
  "not-searched-unreachable": "Not searched: unreachable",
};

/** The meta line under the tab's heading: what the figures count and from when the checks count. */
export function retrievalMetaText(timeZone: string, countingFrom: string | null): string {
  const base = `Counted from this deployment's answers and calls: the stats cover 7 days, the chart 14 days, days in ${timeZone}.`;
  const checks =
    countingFrom === null
      ? " No citation has been checked yet, so stale and gone count from the first check."
      : ` Stale and gone count from ${countingFrom.slice(0, 10)}, when the first citation check was stored.`;
  return base + checks;
}

/** The newest freshness check of a cited document, in words. */
export function checkText(check: string | null): string {
  switch (check) {
    case null:
      return "not checked";
    case "fresh":
      return "current";
    case "as-of":
      return "as of citation";
    case "unknown":
      return "version unknown";
    default:
      return check;
  }
}

// ---- Engine health (spec 085) ----

/** The query of the banner's connection test: fixed, so the test is the same every time. */
export const CONNECTION_TEST_QUERY = "infra-plane connection test";

/** The banner's and the evidence's first line: since when, how many in a row, the error code. */
export function unreachableFactsText(u: EngineUnreachable): string {
  const n = u.failuresInRow;
  return `Failing since ${formatTime(u.since)}: ${n} ${n === 1 ? "search" : "searches"} in a row, newest error code ${u.error}.`;
}

/** When the engine last answered, or that it has not since recording began. */
export function lastAnsweredText(lastAnsweredAt: string | null, nowMs: number): string {
  return lastAnsweredAt === null
    ? "It has not answered since infra-plane started recording."
    : `It last answered ${formatAgo(lastAnsweredAt, nowMs)}.`;
}

/** One capability row while the engine is unreachable (D4): unknown, with the last value in words. */
export function lastKnownText(state: string): string {
  return `last known: ${state}`;
}

export const CELL_WORDS: Record<HealthCellState, string> = {
  answered: "answered",
  slow: "slow",
  failed: "failed",
  "no-calls": "no calls",
};

/** The strip's text equivalent: the counts, then every half-hour that was not "answered". */
export function stripText(h: Pick<EngineHealth, "cells" | "countingFrom">): {
  summary: string;
  notAnswered: string[];
} {
  const counts: Record<HealthCellState, number> = {
    answered: 0,
    slow: 0,
    failed: 0,
    "no-calls": 0,
  };
  for (const c of h.cells) counts[c.state] += 1;
  const summary = `Of the last 48 half-hours: ${counts.answered} answered, ${counts.slow} slow, ${counts.failed} failed, ${counts["no-calls"]} with no calls.`;
  const notAnswered = h.cells
    .filter((c: HealthCell) => c.state !== "answered")
    .map((c) => `${formatTime(c.start)}: ${CELL_WORDS[c.state]}`);
  return { summary, notAnswered };
}

/** The strip's "counts from" line when the call ring is shorter than 24 hours. */
export const countingFromText = (from: string): string =>
  `infra-plane keeps the last 500 calls, so this strip counts from ${formatTime(from)}. Earlier half-hours read as no calls.`;

/** The Engine family state of a call type's newest outcome. */
export function outcomeState(
  o: EngineOutcome | null,
): "reachable" | "unreachable" | "not-searched" {
  return o === null ? "not-searched" : o === "ok" ? "reachable" : "unreachable";
}

export const OP_LABEL: Record<string, string> = {
  search: "Search",
  fetch: "Fetch",
  version: "Current version",
};

export const NO_METRICS_TEXT =
  "This engine does not report metrics. The figures above are measured by infra-plane from outside.";
