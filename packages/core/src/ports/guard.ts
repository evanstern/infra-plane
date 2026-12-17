// Guard port (ADR-0127 decision 6, spec 173). Screens untrusted text at four stages: the user's
// input, a tool's result, the model's output, and proposed memory or knowledge. A verdict is pass,
// flag or block. The guard only raises the bar: a verdict can add friction (taint, a withheld
// result, a refused answer) and never grants anything. The gateway package declares the same shape
// structurally as `GatewayGuardPort`; the app passes it the chain.
import type { GuardRequest, GuardVerdict } from "@infra-plane/contracts";

export type {
  GuardDecisionValue,
  GuardOrigin,
  GuardReason,
  GuardRequest,
  GuardSpan,
  GuardStage,
  GuardVerdict,
} from "@infra-plane/contracts";

export interface GuardPort {
  /** Screens one text. Throws on an adapter fault; the chain applies the stage's fail mode. */
  check(req: GuardRequest): Promise<GuardVerdict>;
}

/** The `GuardPort` of a guard that is off: everything passes. */
export const passGuard: GuardPort = {
  check: async () => ({ decision: "pass", reasons: [], spans: [], adapter: "off", ms: 0 }),
};
