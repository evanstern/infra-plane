// The Drift report in words (spec 159): what differs for each stack, which stacks need the
// operator, and the sentence. Pure; no React. The words are the findings the report already holds
// (`driftSentence`) and the config check's result; nothing here invents a state.
import type { ConfigDrift, DriftCheckView, StackDrift } from "@infra-plane/contracts";
import { driftSentence } from "~/lib/drift";
import { configOf } from "~/lib/drift-checks";
import { joinWhatIsWrong, reportSentence } from "~/lib/report-shape";

export const stackKey = (s: Pick<StackDrift, "host" | "stack">): string => `${s.host}/${s.stack}`;

const FINDINGS_SHOWN = 2;

const bad = (state: StackDrift["declared"] | null): boolean =>
  state === "drifted" || state === "missing";

/** The config check's result for a stack in words; empty when it found nothing to say. */
function configWords(config: ConfigDrift | null): string {
  if (config?.state === "drifted") return "The config check found changes against the last deploy";
  if (config?.state === "failed") {
    return config.reason ? `The config check failed: ${config.reason}` : "The config check failed";
  }
  return "";
}

/**
 * What differs for a stack, in words: its findings (the first two, then a count), or the state
 * when it has none, then the config check. Empty for a stack that matches or is not known.
 */
export function stackWords(s: StackDrift, config: ConfigDrift | null): string {
  const parts: string[] = [];
  if (s.findings.length > 0) {
    parts.push(...s.findings.slice(0, FINDINGS_SHOWN).map(driftSentence));
    const more = s.findings.length - FINDINGS_SHOWN;
    if (more > 0) parts.push(`${more} more ${more === 1 ? "difference" : "differences"}`);
  } else {
    if (s.running === "missing") parts.push("Declared, but not running");
    else if (bad(s.running)) parts.push("What runs differs from what is declared");
    if (s.declared === "missing") parts.push("Not declared");
    else if (s.declared === "drifted") parts.push("The declaration differs between sources");
    if (bad(s.onHost)) parts.push("What is on the host's disk differs from what is declared");
  }
  parts.push(configWords(config));
  return joinWhatIsWrong(parts);
}

/** A stack needs the operator when anything differs, or its config check differs or failed. */
export const stackNeedsYou = (s: StackDrift, config: ConfigDrift | null): boolean =>
  bad(s.declared) ||
  bad(s.onHost) ||
  bad(s.running) ||
  config?.state === "drifted" ||
  config?.state === "failed";

/** The stacks that need the operator, in the order the server sent them (worst first). */
export function driftNeeds(
  stacks: readonly StackDrift[],
  check: DriftCheckView | null,
): StackDrift[] {
  return stacks.filter((s) => stackNeedsYou(s, configOf(check, stackKey(s))));
}

/** "3 of 4 stacks match what is declared. 1 needs you." A stack of unknown state is neither. */
export function driftReportSentence(
  stacks: readonly StackDrift[],
  check: DriftCheckView | null,
): string {
  const needs = driftNeeds(stacks, check);
  const matching = stacks.filter((s) => s.declared === "in-sync" && !needs.includes(s)).length;
  return reportSentence({
    inOrder: matching,
    total: stacks.length,
    needs: needs.length,
    noun: "stack",
    state: "what is declared",
    verbs: ["matches", "match"],
  });
}
