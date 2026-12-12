// The evidence body of vm.proposal (spec 076): the VM, its profile and file, the pull request, the
// plan as proposed (counts and addresses) and where to go next. The item id carries the proposal
// (`vm.proposal:<id>`); the proposal comes from the proposals read. Names and counts only.
import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  ProposalFacts,
  ProposedPlan,
  PullRequestLink,
} from "~/components/provisioning/proposal-parts";
import { getVmProposal, type InboxItem, type VmProposalView } from "~/lib/api";
import { proposalPath } from "~/lib/provisioning";

export function VmProposalBody({ item }: { item: InboxItem }) {
  const id = item.id.slice(item.kind.length + 1);
  const [proposal, setProposal] = useState<VmProposalView | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    getVmProposal(id).then(
      (p) => {
        if (!cancelled) setProposal(p);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (failed) {
    return <p className="text-sm text-muted-foreground">The proposal could not be read.</p>;
  }
  if (proposal === undefined) return <p className="text-sm text-muted-foreground">Loading...</p>;
  if (proposal === null) {
    return <p className="text-sm text-muted-foreground">The proposal no longer exists.</p>;
  }
  return (
    <section data-slot="vm-proposal-body" className="space-y-3">
      <h3 className="text-sm font-semibold">What is proposed</h3>
      <ProposalFacts proposal={proposal} />
      <PullRequestLink proposal={proposal} />
      <ProposedPlan proposal={proposal} />
      <p className="text-sm">
        <Link to={proposalPath(proposal.id)} className="underline underline-offset-2">
          Open the proposal
        </Link>
      </p>
    </section>
  );
}
