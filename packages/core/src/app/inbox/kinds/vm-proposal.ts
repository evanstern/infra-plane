// vm.proposal (spec 076): one item per VM proposal that still needs a person. An open proposal
// waits for its pull request to be reviewed; a merged one waits for its apply plan. A proposal
// that already has a pending `iac.apply` plan is absorbed into that plan's own item
// (`plan.pending`), and one that was applied, failed or closed needs nothing here.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import { effectiveStatus, isIacTarget } from "../../../domain/plan.js";
import type { InboxKind } from "../types.js";

const HREF = (id: string): string => `/estate/vms/proposals/${encodeURIComponent(id)}`;

export const vmProposal: InboxKind = {
  id: "vm.proposal",
  group: "this-week",
  collect: ({ vmProposals, pendingPlans, now }) => {
    const absorbed = new Set<string>();
    for (const p of pendingPlans) {
      if (
        p.action === "iac.apply" &&
        isIacTarget(p.target) &&
        p.target.proposalId &&
        effectiveStatus(p, now) === "pending"
      ) {
        absorbed.add(p.target.proposalId);
      }
    }
    return (vmProposals ?? [])
      .filter((v) => (v.state === "open" || v.state === "merged") && !absorbed.has(v.id))
      .map((v): InboxItem => {
        const open = v.state === "open";
        const created = new Date(v.createdAt);
        return {
          id: `vm.proposal:${v.id}`,
          kind: "vm.proposal",
          group: "this-week",
          // The Plan family: an open pull request waits for review (pending); a merged one waits for its apply.
          pill: { family: "Plan", state: open ? "pending" : "approved" },
          title: open
            ? `VM ${v.name} proposed: pull request waiting for review`
            : `VM ${v.name} merged: apply not planned yet`,
          entity: { kind: "vm-proposal", id: v.id, name: v.name, href: HREF(v.id) },
          since: created,
          sinceWord: open ? "proposed" : "merged",
          deadline: null,
          rankReason: open
            ? `This week: the pull request for VM ${v.name} is open and waiting for review.`
            : `This week: the pull request for VM ${v.name} merged; the VM does not exist until the change is applied.`,
          fingerprint: fingerprintOf(["vm.proposal", v.id, v.state]),
          action: open
            ? { label: "Review pull request", href: v.pr.url }
            : { label: "Plan apply", href: HREF(v.id) },
          secondary: open ? { label: "Open the proposal", href: HREF(v.id) } : null,
          evidence: [
            {
              fact: `Proposal ${v.name} (${v.profile}): pull request ${v.pr.repo}#${v.pr.number} is ${v.state}`,
              source: "vm-proposals",
              at: created,
              stale: false,
            },
          ],
          report: { label: "Estate", href: "/estate" },
          note: null,
        };
      });
  },
};
