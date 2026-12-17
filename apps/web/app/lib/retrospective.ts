// Words for the weekly retrospective pages (spec 177): small pure helpers.
import type { RetroProposalView, RetroRunView } from "@infra-plane/contracts";

const MINER_TEXT: Record<string, string> = {
  "knowledge-gap": "Knowledge gap",
  "eval-case": "Eval case",
};

/** A miner or finding kind as words: known kinds named, others with dashes made spaces. */
export function kindText(kind: string): string {
  return MINER_TEXT[kind] ?? kind.replace(/[-_.]+/g, " ");
}

/** Where an evidence row is read: the Audit page at that row. */
export const evidencePath = (seq: number): string => `/audit?seq=${seq}`;

/** What accepting a proposal does, in a few words. */
export function acceptText(p: Pick<RetroProposalView, "action">): string {
  return p.action.kind === "research-item"
    ? "Accepting opens a research item."
    : "Accepting creates an eval case draft.";
}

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
