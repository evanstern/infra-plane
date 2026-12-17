// The judge check's measurement (spec 122 D4, spec 176 D2): the judge role over the calibration
// cases, tallied per label. The model service stores the result as the role's last check; a judge
// comparison (spec 176 D4) measures the same way inside one run and keeps the rates on that run.
import type { JudgeRate } from "@infra-plane/contracts";
import { type LlmProviderPort, NotLocalAddressError } from "../../ports/llm-provider.js";
import { wilsonInterval } from "../evals/task-score.js";
import { buildJudgeMessages, parseJudgeVerdict } from "../qa-prompts.js";
import type { JudgeCalibrationCase } from "./judge-calibration.js";

/** Cases of one label: how many, how many the judge got right, how many it gave no verdict for. */
export interface JudgeTallyRate {
  hits: number;
  total: number;
  parse: number;
}

/** The positive class is `unsupported`: catching a bad citation is the judge's job. */
export interface JudgeTally {
  /** Unsupported cases judged unsupported (TPR). */
  readonly unsupported: JudgeTallyRate;
  /** Supported cases judged supported (TNR). */
  readonly supported: JudgeTallyRate;
}

export const rateOfTally = (r: JudgeTallyRate): JudgeRate => {
  const ci = wilsonInterval(r.hits, r.total);
  return {
    hits: r.hits,
    total: r.total,
    parse: r.parse,
    rate: r.total === 0 ? null : r.hits / r.total,
    low: ci?.low ?? null,
    high: ci?.high ?? null,
  };
};

export interface MeasureJudgeOptions {
  readonly cases: readonly JudgeCalibrationCase[];
  /** The router (or any port): each call is made with purpose `judge`. */
  readonly llm: LlmProviderPort;
  readonly deadline: Date;
  /** Cases in flight at once. Default 4. */
  readonly concurrency?: number;
  readonly maxTokens?: number;
}

/**
 * Asks the judge about every case. A reply it cannot read, and a call that fails, count as `parse`
 * for the case's label and as no hit. A refusal by the local-only rule ends the check.
 */
export const measureJudge = async (opts: MeasureJudgeOptions): Promise<JudgeTally> => {
  const tally = {
    supported: { hits: 0, total: 0, parse: 0 },
    unsupported: { hits: 0, total: 0, parse: 0 },
  };
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const c = opts.cases[next++];
      if (!c) return;
      const t = tally[c.verdict];
      t.total += 1;
      try {
        const reply = await opts.llm.complete({
          purpose: "judge",
          messages: buildJudgeMessages(c.claim, c.excerpt, { citations: 1 }),
          maxTokens: opts.maxTokens ?? 256,
          deadline: opts.deadline,
        });
        const v = parseJudgeVerdict(reply);
        if (v === "not-verified") t.parse += 1;
        else if (v === c.verdict) t.hits += 1;
      } catch (err) {
        if (err instanceof NotLocalAddressError) throw err;
        t.parse += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 4 }, worker));
  return tally;
};
