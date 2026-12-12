import { Link } from "react-router";
import {
  ProposalAction,
  ProposalFacts,
  ProposedPlan,
  PullRequestLink,
  ValuesTable,
} from "~/components/provisioning/proposal-parts";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getVmProposal, isSignedOut, loadSignedIn } from "~/lib/api";
import { vmProposalView } from "~/lib/views";
import type { Route } from "./+types/estate.vms.proposals.$id";

export const handle = { view: vmProposalView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "VM proposal - infra-plane" }];
}

// A VM proposal (spec 076): the Inbox item's link lands here. It shows the pull request, the plan as
// proposed and, once the pull request merged, "Plan apply".
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => ({ proposal: await getVmProposal(params.id) }));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">VM proposal</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function VmProposalPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  const { proposal } = loaderData;
  if (proposal === null) {
    return (
      <section className="space-y-4">
        <TreeButton />
        <h1 className="text-2xl font-semibold">VM proposal not found</h1>
        <p className="text-sm text-muted-foreground">No proposal has that id.</p>
        <Link to="/inbox" className="text-sm underline">
          Back to the Inbox
        </Link>
      </section>
    );
  }
  return (
    <section className="max-w-3xl space-y-6">
      <TreeButton />
      <h1 className="text-2xl font-semibold">
        New VM <span className="mono">{proposal.name}</span>
      </h1>
      <ProposalFacts proposal={proposal} />
      <PullRequestLink proposal={proposal} />
      <ProposalAction proposal={proposal} />
      <ProposedPlan proposal={proposal} />
      <ValuesTable proposal={proposal} />
    </section>
  );
}
