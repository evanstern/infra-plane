// Builds the guard chain from configuration (spec 173 D2, D3): the adapters named by `IP_GUARD`, in
// order, each over its own settings. Nothing is on by assumption; with `IP_GUARD` unset the chain is
// off and every text passes. The llm-judge adapter asks the model service's `guard` role.
import {
  createGuardChain,
  createLlmJudgeGuard,
  type GuardChain,
  type GuardChainAdapter,
  type LlmProviderPort,
} from "@infra-plane/core";
import { createFakeGuard } from "@infra-plane/guard-fake";
import { createHeuristicGuard } from "@infra-plane/guard-heuristic";
import { createHttpClassifierGuard } from "@infra-plane/guard-http-classifier";
import type { GuardConfig } from "./guard-config.js";

export interface GuardWiringDeps {
  /** The router the llm-judge adapter asks, read at each call; null when no model is configured. */
  readonly llm: () => LlmProviderPort | null;
  readonly fetch?: typeof fetch;
  /** Leave the llm-judge adapter out: the gateway role has no model service (spec 171 D6). */
  readonly withoutLlmJudge?: boolean;
}

export const buildGuardChain = (cfg: GuardConfig, deps: GuardWiringDeps): GuardChain => {
  const adapters: GuardChainAdapter[] = [];
  for (const id of cfg.adapters) {
    switch (id) {
      case "heuristic":
        adapters.push({
          id,
          guard: createHeuristicGuard({
            ...(cfg.rules ? { extraRules: cfg.rules } : {}),
            knownHosts: cfg.knownHosts,
          }),
        });
        break;
      case "http-classifier":
        if (cfg.classifier) {
          adapters.push({
            id,
            guard: createHttpClassifierGuard({
              url: cfg.classifier.url,
              riskyLabels: cfg.classifier.riskyLabels,
              flagAt: cfg.classifier.flagAt,
              blockAt: cfg.classifier.blockAt,
              timeoutMs: cfg.timeoutMs,
              ...(deps.fetch ? { fetch: deps.fetch } : {}),
            }),
          });
        }
        break;
      case "llm-judge":
        if (deps.withoutLlmJudge) break;
        // With no model the adapter errors on every call, and the stage's failure mode decides.
        adapters.push({
          id,
          guard: {
            check: (req) => {
              const llm = deps.llm();
              if (!llm) throw new Error("no model is configured for the guard role");
              return createLlmJudgeGuard({ llm, deadlineMs: cfg.timeoutMs }).check(req);
            },
          },
        });
        break;
      case "fake":
        adapters.push({ id, guard: createFakeGuard() });
        break;
    }
  }
  return createGuardChain({
    adapters,
    fail: cfg.fail,
    timeoutMs: cfg.timeoutMs,
    maxChars: cfg.maxChars,
  });
};
