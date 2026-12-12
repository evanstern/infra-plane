// The pieces of a VM proposal (spec 076) the proposal page and the Inbox evidence body share: the
// facts, the pull request link, the plan as proposed, and the next action. Names, counts, resource
// addresses and the non-secret values entered; no credential is in anything shown here.
import { describeIacCounts, type VmProposalView } from "@infra-plane/contracts";
import { Badge } from "@infra-plane/ui/components/ui/badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { ApiError, createIacApplyPlan } from "~/lib/api";
import { PROPOSAL_STATE_WORD } from "~/lib/provisioning";
import { PlanTable } from "./preview-panel";

/** Only an http(s) address is followed. */
const safeHref = (url: string): string | null => (/^https?:\/\//i.test(url) ? url : null);

export function PullRequestLink({ proposal }: { proposal: VmProposalView }) {
  const pr = proposal.pr;
  const href = safeHref(pr.url);
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      {href === null ? (
        <span>Pull request #{pr.number}</span>
      ) : (
        <a
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          className="underline underline-offset-2"
        >
          Review pull request
        </a>
      )}
      <span className="mono text-muted-foreground">
        {pr.repo}#{pr.number}
      </span>
      <Badge variant="outline">{pr.state}</Badge>
    </p>
  );
}

export function ProposalFacts({ proposal }: { proposal: VmProposalView }) {
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
      <dt className="text-muted-foreground">VM</dt>
      <dd className="mono">{proposal.name}</dd>
      <dt className="text-muted-foreground">Profile</dt>
      <dd className="mono">{proposal.profile}</dd>
      <dt className="text-muted-foreground">State</dt>
      <dd>
        <Badge variant="outline">{PROPOSAL_STATE_WORD[proposal.state]}</Badge>
      </dd>
      <dt className="text-muted-foreground">File</dt>
      <dd className="mono break-all">{proposal.file.path}</dd>
      {proposal.pr.mergeCommit ? (
        <>
          <dt className="text-muted-foreground">Merge commit</dt>
          <dd className="mono break-all">{proposal.pr.mergeCommit}</dd>
        </>
      ) : null}
      <dt className="text-muted-foreground">Proposed</dt>
      <dd>{proposal.createdAt}</dd>
    </dl>
  );
}

/** The plan as it was when the proposal opened (a speculative plan, not the apply plan). */
export function ProposedPlan({ proposal }: { proposal: VmProposalView }) {
  const s = proposal.speculative;
  return (
    <section aria-label="Plan at proposal time" className="space-y-2">
      <h3 className="text-sm font-semibold">Plan when it was proposed</h3>
      <p data-slot="plan-counts" className="text-sm">
        {describeIacCounts(s.counts)}
      </p>
      <PlanTable changes={s.changes} outside={[]} />
    </section>
  );
}

export function ValuesTable({ proposal }: { proposal: VmProposalView }) {
  const rows = Object.entries(proposal.values);
  if (rows.length === 0) return null;
  return (
    <section aria-label="Values entered" className="space-y-1">
      <h3 className="text-sm font-semibold">Values entered</h3>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="mono break-all">{Array.isArray(v) ? v.join(", ") : String(v)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * The next action: review while the pull request is open; "Plan apply" once it merged (which makes
 * the `iac.apply` plan and opens its page, where the operator approves and applies); the plan's
 * page once there is one. Planning writes nothing but the plan.
 */
export function ProposalAction({ proposal }: { proposal: VmProposalView }) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function plan() {
    setBusy(true);
    setError(null);
    try {
      const created = await createIacApplyPlan(proposal.id, csrf);
      void navigate(`/plans/${encodeURIComponent(created.id)}`);
    } catch (e) {
      setError(
        e instanceof ApiError ? (e.detail ?? e.message) : "The apply plan could not be made",
      );
    } finally {
      setBusy(false);
    }
  }

  if (proposal.state === "open") {
    return (
      <p className="text-sm text-muted-foreground">
        Waiting for the pull request to be reviewed and merged on the forge. Merging is yours;
        infra-plane never merges.
      </p>
    );
  }
  if (proposal.state === "merged") {
    return (
      <div className="space-y-1">
        <Button type="button" size="sm" disabled={busy} onClick={() => void plan()}>
          Plan apply
        </Button>
        <p className="text-xs text-muted-foreground">
          Plans the change at the merge revision. Nothing runs until you approve and apply the plan.
        </p>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    );
  }
  if (proposal.applyPlanId) {
    return (
      <p className="text-sm">
        <Link
          to={`/plans/${encodeURIComponent(proposal.applyPlanId)}`}
          className="underline underline-offset-2"
        >
          Open the apply plan
        </Link>
      </p>
    );
  }
  return (
    <p className="text-sm text-muted-foreground">
      {proposal.state === "closed"
        ? "The pull request was closed without merging, so nothing will be applied."
        : "Nothing more to do here."}
    </p>
  );
}
