// Display text for why a citation's level-3 check ended not verified (spec 011 FR-007).
// The design-system chip stays generic: it receives this text as a prop.
import type { AbstainReason } from "@infra-plane/contracts";
import type { Level3Reason } from "./qa-turn";

export const LEVEL3_REASON_TEXT: Record<Level3Reason, string> = {
  parse: "the checker's reply could not be read",
  "call-failed": "the checker could not be reached",
  deadline: "the check did not finish in time",
  "missing-chunk": "the source excerpt was not kept",
  stopped: "the answer stopped before it was checked",
  interrupted: "the check was interrupted",
};

/** The text for a stored reason; undefined when there is none. */
export function reasonText(reason: Level3Reason | null | undefined): string | undefined {
  return reason ? LEVEL3_REASON_TEXT[reason] : undefined;
}

/** What an abstained answer says about why, by abstain reason. */
export const ABSTAIN_TEXT: Record<AbstainReason, string> = {
  "no-hits": "No source supports an answer to this question.",
  "no-support": "The sources searched do not support an answer.",
  "all-citations-failed": "Every citation the draft answer made failed its checks.",
  uncited: "The draft answer made claims without citing a source.",
  "sources-down": "No source could be reached, so no model was asked.",
  "guard-held-message": "The guard held this message back, so no model was asked.",
  "guard-held-answer": "The guard held this answer back.",
};
