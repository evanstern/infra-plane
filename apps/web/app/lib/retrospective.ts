// Words for the weekly retrospective pages (spec 177): small pure helpers.
import type { RetroProposalView, RetroRunView } from "@infra-plane/contracts";

const MINER_TEXT: Record<string, string> = {
  "knowledge-gap": "Knowledge gap",
  "eval-case": "Eval case",
  lesson: "Lesson",
  "runbook-draft": "Runbook draft",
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
export function decisionText(p: Pick<RetroProposalView, "state">): string {
  return p.state === "accepted" ? "Accepted" : p.state === "dismissed" ? "Dismissed" : "Open";
}

/** The label of the link to an accepted proposal's review. */
export const captureReviewLabel = (p: Pick<RetroProposalView, "action">): string =>
  p.action.kind === "runbook-draft" ? "Review the runbook change" : "Review the lesson";
