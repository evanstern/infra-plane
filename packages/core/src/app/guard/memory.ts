// The memory stage of the guard (spec 173 D5): `screenProposal` screens text proposed as memory or
// knowledge before it is offered for confirmation. Today the proposals are the knowledge capture
// drafts of ADR-0051; the memory wiki (TASK-206) calls the same function. It never grants anything:
// a block holds the proposal back, a flag adds a note the person reads before they confirm. A
// guard that is off, or absent, passes.
import type { GuardOrigin, GuardReason, GuardVerdict } from "@infra-plane/contracts";
import type { GuardPort } from "../../ports/guard.js";
import { DEFAULT_GUARD_FAIL, GUARD_UNAVAILABLE } from "./chain.js";

export interface ProposalScreen {
  readonly decision: GuardVerdict["decision"];
  readonly reasons: readonly GuardReason[];
  /** True when the proposal must not be offered (a block). */
  readonly held: boolean;
  /** One sentence for the person, set on a flag or a block. */
  readonly note: string | null;
}

const PASS: ProposalScreen = { decision: "pass", reasons: [], held: false, note: null };

const codes = (reasons: readonly GuardReason[]): string =>
  reasons.map((r) => r.code).join(", ") || "flagged";

/** Screens `text` as the `memory` stage. `origin.kind` is `memory-proposal`; `id` names the proposal. */
export const screenProposal = async (
  guard: GuardPort | null | undefined,
  text: string,
  origin: GuardOrigin = { kind: "memory-proposal" },
): Promise<ProposalScreen> => {
  if (!guard) return PASS;
  let verdict: GuardVerdict;
  try {
    verdict = await guard.check({ stage: "memory", text, origin });
  } catch {
    const closed = DEFAULT_GUARD_FAIL.memory === "closed";
    verdict = {
      decision: closed ? "flag" : "pass",
      reasons: [{ code: GUARD_UNAVAILABLE, message: "The guard could not screen this proposal." }],
      spans: [],
      adapter: "chain",
      ms: 0,
    };
  }
  if (verdict.decision === "block") {
    return {
      decision: "block",
      reasons: verdict.reasons,
      held: true,
      note: `The guard held this proposal back (${codes(verdict.reasons)}).`,
    };
  }
  if (verdict.decision === "flag") {
    return {
      decision: "flag",
      reasons: verdict.reasons,
      held: false,
      note: `The guard flagged this text (${codes(verdict.reasons)}). Read it before you confirm.`,
    };
  }
  return { ...PASS, reasons: verdict.reasons };
};
