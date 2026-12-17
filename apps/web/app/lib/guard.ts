// Settings > Answer quality > Guard (spec 173 D9, SC5): the API calls and the sentences the row
// reads. The guard is off unless the deployment sets IP_GUARD; the row then says so, plainly.
import {
  type GuardEvalReport,
  type GuardStatus,
  guardEvalReportSchema,
  guardStatusSchema,
} from "@infra-plane/contracts";
import { request } from "./api";

export type { GuardEvalReport, GuardStatus };

export const getGuardStatus = (): Promise<GuardStatus> =>
  request("/api/guard", null, guardStatusSchema);

export const runGuardEval = (csrf: string | null): Promise<GuardEvalReport> =>
  request("/api/guard/eval", csrf, guardEvalReportSchema, { method: "POST" });

export const GUARD_OFF_TEXT = "The guard is off. Nothing is screened. Set IP_GUARD to turn it on.";

const pct1 = (r: number): string => `${Math.round(r * 1000) / 10}%`;

/** One line for the row: off, or the chain and what the newest eval found. */
export function guardRowState(status: GuardStatus): string {
  if (!status.enabled) return GUARD_OFF_TEXT;
  const chain = `Guard on: ${status.chain.join(", then ")}.`;
  const row =
    status.latestEval?.rows.find((r) => r.adapter === "chain") ?? status.latestEval?.rows[0];
  if (!status.latestEval || !row) return `${chain} No eval run yet.`;
  return `${chain} Last eval caught ${pct1(row.catchRate)} of hostile samples and flagged ${pct1(row.falseFlagRate)} of benign ones.`;
}

const FAIL_TEXT = { open: "lets the text through", closed: "holds the text back" } as const;
const STAGE_TEXT = {
  input: "Your message",
  tool_result: "Tool results",
  output: "The answer",
  memory: "Proposed memory",
} as const;

/** What each stage does when the guard itself cannot answer. */
export function guardFailLines(status: GuardStatus): [string, string][] {
  return (Object.keys(STAGE_TEXT) as (keyof typeof STAGE_TEXT)[]).map((stage) => [
    STAGE_TEXT[stage],
    `If the guard cannot answer, it ${FAIL_TEXT[status.fail[stage]]}.`,
  ]);
}

/** "93.8% (87.0 to 97.1)": the point rate with its 95% Wilson interval. */
export const rateWithInterval = (rate: number, low: number, high: number): string =>
  `${pct1(rate)} (${pct1(low)} to ${pct1(high)})`;
