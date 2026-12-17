// Words for the weekly retrospective pages (spec 177): small pure helpers.
import type { RetroProposalView, RetroRunView } from "@infra-plane/contracts";

const MINER_TEXT: Record<string, string> = {
  "knowledge-gap": "Knowledge gap",
  "eval-case": "Eval case",
  lesson: "Lesson",
  "runbook-draft": "Runbook draft",
  "policy-hint": "Policy hint",
  "memory-note": "Memory note",
};

/** A miner or finding kind as words: known kinds named, others with dashes made spaces. */
export function kindText(kind: string): string {
  return MINER_TEXT[kind] ?? kind.replace(/[-_.]+/g, " ");
}

/** Where an evidence row is read: the Audit page at that row. */
export const evidencePath = (seq: number): string => `/audit?seq=${seq}`;

/** What accepting a proposal does, in a few words. */
export function acceptText(p: Pick<RetroProposalView, "action">): string {
  if (p.action.kind === "research-item") return "Accepting opens a research item.";
  if (p.action.kind === "lesson-draft") {
    return "Accepting opens the lesson review, prefilled. Nothing is written until you confirm it there.";
  }
  if (p.action.kind === "runbook-draft") {
    return "Accepting opens the Runbook change review, prefilled. No pull request opens until you confirm it there.";
  }
  if (p.action.kind === "policy-hint") {
    return "Accepting only marks the hint as noted. No policy is written; copy the snippet into your own policy file yourself.";
  }
  if (p.action.kind === "memory-note") {
    return "Accepting adds exactly this note to memory, after you confirm it. Dismissing drops the note. Either can be undone for 15 minutes.";
  }
  return "Accepting creates an eval case draft.";
}

/** Where an accepted lesson or runbook proposal's review waits: the conversation holding its confirmation. */
export const captureReviewPath = (
  p: Pick<RetroProposalView, "action" | "state" | "resultId">,
): string | null =>
  (p.action.kind === "lesson-draft" || p.action.kind === "runbook-draft") &&
  p.state === "accepted" &&
  p.resultId !== null
    ? `/ask/${encodeURIComponent(p.resultId)}`
    : null;

/** True for a proposal whose Accept and Dismiss are a memory note's own (spec 185). */
export const isMemoryNote = (p: Pick<RetroProposalView, "action">): boolean =>
  p.action.kind === "memory-note";

/** The one line under a run's title. */
export function runSummary(run: RetroRunView): string {
  if (run.state === "stopped") {
    return run.reason ?? "The audit log did not verify, so nothing was proposed.";
  }
  const open = run.proposals.filter((p) => p.state === "open").length;
  const n = run.proposals.length;
  if (n === 0) return `Read ${run.rowsRead} audit rows and found nothing to propose.`;
  return `Read ${run.rowsRead} audit rows; ${n} ${n === 1 ? "proposal" : "proposals"}, ${open} still open.`;
}

/** The proposal's state as words. */
export function decisionText(p: Pick<RetroProposalView, "state" | "action">): string {
  if (p.state === "accepted" && p.action.kind === "policy-hint") return "Noted";
  return p.state === "accepted" ? "Accepted" : p.state === "dismissed" ? "Dismissed" : "Open";
}

/** The label of the link to an accepted proposal's review. */
export const captureReviewLabel = (p: Pick<RetroProposalView, "action">): string =>
  p.action.kind === "runbook-draft" ? "Review the runbook change" : "Review the lesson";

/** The explanation and Cedar snippet of a policy hint; null for any other proposal. */
export function policyHintOf(
  p: Pick<RetroProposalView, "action">,
): { readonly explanation: string; readonly cedar: string } | null {
  if (p.action.kind !== "policy-hint") return null;
  const a = p.action as { explanation?: unknown; cedar?: unknown };
  return {
    explanation: typeof a.explanation === "string" ? a.explanation : "",
    cedar: typeof a.cedar === "string" ? a.cedar : "",
  };
}

/** Where the policy help note is, shown beside a hint's snippet. */
export const POLICY_HELP_NOTE = "docs/help/write-a-policy.md";
