// Context engine screens (spec 082): the words the list and the Overview use, kept apart from the
// components so they can be tested without a DOM.
import type { EngineLastSearch, EngineSummary, EngineVersions } from "@infra-plane/contracts";
import { formatAgo } from "@infra-plane/ui/lib/format";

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
