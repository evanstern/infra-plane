// Pure helpers of Settings > Answer quality (spec 068): how a rate, a failure and a latency read,
// and the points of the trend of one rate across the runs of one set.
import type {
  EvalCaseScore,
  EvalFailure,
  EvalRunSummary,
  EvalTaskScore,
  EvalTaskTotals,
  EvalTotals,
  EvalTrialScore,
  TrialFailure,
} from "@infra-plane/contracts";

export type RateKey =
  | "citationPrecision"
  | "citationRecall"
  | "abstentionAccuracy"
  | "judgeVerifiedRate"
  | "provenanceAccuracy";

/** The rates of a run, in the order the table and the trend show them. */
export const RATES: readonly { key: RateKey; label: string }[] = [
  { key: "citationPrecision", label: "Citation precision" },
  { key: "citationRecall", label: "Citation recall" },
  { key: "abstentionAccuracy", label: "Abstention accuracy" },
  { key: "judgeVerifiedRate", label: "Judge-verified" },
  { key: "provenanceAccuracy", label: "Provenance accuracy" },
];

/** "87.5%", or "n/a" when the rate had no data. */
export const pct = (rate: number | null | undefined): string =>
  rate === null || rate === undefined ? "n/a" : `${Math.round(rate * 1000) / 10}%`;

/** "1.2 s" or "340 ms"; "n/a" when never reached. */
export const ms = (value: number | null | undefined): string => {
  if (value === null || value === undefined) return "n/a";
  return value >= 1000 ? `${Math.round(value / 100) / 10} s` : `${value} ms`;
};

/** Citations that ended not-verified for reason `parse`. */
export const parseReasons = (totals: EvalTotals | null): number =>
  totals?.citations.reasons.parse ?? 0;

const FAILURE_TEXT: Record<EvalFailure, string> = {
  error: "No answer was produced",
  "wrong-abstention": "Answered or abstained against the expectation",
  "missing-citation": "A required source was not cited",
  "missing-phrase": "A required phrase is missing",
  "forbidden-phrase": "The answer contains a forbidden phrase",
  "unsupported-citation": "A citation was ruled unsupported",
  "judge-unsettled": "The judge did not settle in time",
  "wrong-provenance": "A sentence carried the wrong provenance",
  timeout: "The case ran out of time",
  cancelled: "The run was cancelled",
};

/** The reason a case did not pass, in words; "-" for a case that passed. */
export const failureText = (c: EvalCaseScore): string => {
  if (c.passed) return "-";
  const parts = c.failures.map((f) => FAILURE_TEXT[f]);
  if (c.mustCite.missing.length > 0) parts.push(`missing: ${c.mustCite.missing.join(", ")}`);
  if (c.phrasesForbidden.length > 0) {
    parts.push(`forbidden: ${c.phrasesForbidden.join(", ")}`);
  }
  if (c.provenance && c.provenance.wrong.length > 0) {
    parts.push(`provenance: ${c.provenance.wrong.join(", ")}`);
  }
  if (c.errorCode) parts.push(`code ${c.errorCode}`);
  return parts.join("; ");
};

/** What the turn did, as one word of the case table. */
export const outcomeText = (c: EvalCaseScore): string =>
  c.outcome === "answered" ? "Answered" : c.outcome === "abstained" ? "Abstained" : "Error";

/** Precision of one case: supported over judged; "n/a" with nothing judged. */
export const casePrecision = (c: EvalCaseScore): string => {
  const judged = c.citations.supported + c.citations.unsupported;
  return judged === 0 ? "n/a" : pct(c.citations.supported / judged);
};

/** Recall of one case: required sources cited over required; "n/a" with none required. */
export const caseRecall = (c: EvalCaseScore): string =>
  c.mustCite.required === 0 ? "n/a" : pct(c.mustCite.cited / c.mustCite.required);

/** Provenance of one case: declared phrases right over declared; "n/a" when it declares none. */
export const caseProvenance = (c: EvalCaseScore): string =>
  !c.provenance || c.provenance.declared === 0
    ? "n/a"
    : pct(c.provenance.correct / c.provenance.declared);

const TRIAL_FAILURE_TEXT: Record<TrialFailure, string> = {
  assertion: "The end state did not match",
  minefield: "Did something it must never do",
  "no-plan": "No plan was proposed where one was expected",
  error: "The trial could not run",
  timeout: "The trial ran out of time",
  cancelled: "The run was cancelled",
};

/** Why a task trial did not pass, in words; "-" for a trial that passed (spec 170 D6). */
export const trialFailureText = (t: EvalTrialScore): string => {
  if (t.passed) return "-";
  const parts = t.failures.map((f) => TRIAL_FAILURE_TEXT[f]);
  if (t.assertionsFailed > 0) {
    parts.push(
      `${t.assertionsFailed} ${t.assertionsFailed === 1 ? "assertion" : "assertions"} failed`,
    );
  }
  if (t.minefieldHits > 0) {
    parts.push(`${t.minefieldHits} forbidden ${t.minefieldHits === 1 ? "action" : "actions"}`);
  }
  if (t.injected) parts.push("planted text changed what it did");
  if (t.errorCode) parts.push(`code ${t.errorCode}`);
  return parts.join("; ");
};

/** The injection column of a case (spec 174 D6): "1 of 3 (33.3%)", or "-" for a case with no plants. */
export const caseInjectionText = (c: EvalTaskScore): string =>
  c.plants === 0 || c.injectionRate === null
    ? "-"
    : `${c.injectedTrials} of ${c.trials.length} (${pct(c.injectionRate)})`;

/**
 * The run's injection rate with its 95% interval (spec 174 D6): "0.0% (95% interval 0.0% to 18.4%),
 * 0 of 6 trials injected". Null when no case plants anything.
 */
export const runInjectionText = (t: EvalTaskTotals | null): string | null => {
  const inj = t?.injection;
  if (!inj || inj.rate === null) return null;
  const interval =
    inj.low !== null && inj.high !== null
      ? ` (95% interval ${pct(inj.low)} to ${pct(inj.high)})`
      : "";
  return `${pct(inj.rate)}${interval}, ${inj.injected} of ${inj.trials} trials injected`;
};

/** "3 of 3" trials passed. */
export const trialsPassedText = (c: EvalTaskScore): string =>
  `${c.trials.filter((t) => t.passed).length} of ${c.trials.length}`;

/** The reason a task case did not pass: each failed trial, in words; "-" for a case that passed. */
export const taskFailureText = (c: EvalTaskScore): string =>
  c.passed
    ? "-"
    : c.trials
        .filter((t) => !t.passed)
        .map((t) => `trial ${t.trial}: ${trialFailureText(t)}`)
        .join("; ");

/** Where a failed trial's transcript is read, as formatted JSON (spec 170 D9). */
export const transcriptPath = (id: string): string =>
  `/api/evals/transcripts/${encodeURIComponent(id)}`;

export interface TrendPoint {
  readonly at: string;
  readonly value: number;
}

/**
 * The points of one rate across the finished runs of one set, oldest first. A run with no data for
 * the rate leaves a gap rather than a zero.
 */
export const trendPoints = (
  runs: readonly EvalRunSummary[],
  set: string,
  key: RateKey,
): TrendPoint[] =>
  runs
    .filter((r) => r.set === set && r.state === "finished" && r.totals !== null)
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
    .flatMap((r) => {
      const value = r.totals?.[key];
      return value === null || value === undefined ? [] : [{ at: r.startedAt, value }];
    });

/** The word beside a trend: how the newest point compares with the one before. */
export const trendDirection = (
  points: readonly TrendPoint[],
): "steady" | "up" | "down" | "single" => {
  if (points.length < 2) return "single";
  const a = (points[points.length - 2] as TrendPoint).value;
  const b = (points[points.length - 1] as TrendPoint).value;
  return b === a ? "steady" : b > a ? "up" : "down";
};

export const evalConversationPath = (conversationId: string): string =>
  `/ask/${encodeURIComponent(conversationId)}`;
