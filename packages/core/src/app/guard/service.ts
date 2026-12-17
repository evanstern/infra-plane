// The guard as Settings sees it (spec 173 D9, SC5): whether it is on, the chain and the failure
// mode of each stage, the newest eval report, and an operator's "run the eval now".
import type { GuardEvalCorpus, GuardEvalReport, GuardStatus } from "@infra-plane/contracts";
import type { Actor } from "../../domain/audit.js";
import { GateError } from "../../domain/plan.js";
import type { GuardChain } from "./chain.js";
import { type GuardEvalAdapter, type GuardEvalStore, runGuardEval } from "./eval.js";

export interface GuardService {
  status(): Promise<GuardStatus>;
  /** Runs the corpus through each configured adapter and the chain, and keeps the report. */
  run(actor: Actor): Promise<GuardEvalReport>;
}

export interface GuardServiceOptions {
  readonly chain: GuardChain;
  readonly evals: GuardEvalStore;
  readonly corpus: () => GuardEvalCorpus;
  /** The adapters to score: each configured one alone, then the chain when there are several. */
  readonly adapters: () => readonly GuardEvalAdapter[];
  readonly clock: () => Date;
}

export const createGuardService = (o: GuardServiceOptions): GuardService => ({
  async status() {
    return {
      enabled: o.chain.enabled,
      chain: [...o.chain.ids],
      fail: { ...o.chain.fail },
      latestEval: await o.evals.latest(),
    };
  },
  async run(actor) {
    if (actor.kind !== "operator") {
      throw new GateError("not-operator", "only an operator can run the guard eval");
    }
    if (!o.chain.enabled) {
      throw new GateError("precheck-failed", "the guard is off; set IP_GUARD to run its eval");
    }
    const report = await runGuardEval(o.corpus(), o.adapters(), o.clock);
    await o.evals.save(report);
    return report;
  },
});
