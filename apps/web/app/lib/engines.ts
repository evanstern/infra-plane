// Context engine screens (spec 082): the words the list and the Overview use, kept apart from the
// components so they can be tested without a DOM.
import type { EngineLastSearch, EngineSummary, EngineVersions } from "@infra-plane/contracts";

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
