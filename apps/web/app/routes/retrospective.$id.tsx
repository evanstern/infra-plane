// The weekly retrospective review (spec 177 D5, D6): one run's proposals, each with the audit rows
// it rests on. A tainted proposal says "Needs your review", has no one-click Accept, and is
// accepted only after its full preview has been opened (the API refuses otherwise).
import type { RetroProposalView, RetroRunView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { SignInCard } from "~/components/sign-in-card";
import { useCsrf } from "~/components/vm-actions";
import {
  acceptRetroProposal,
  dismissRetroProposal,
  formatTime,
  gateRefusalText,
  getRetroRun,
  isSignedOut,
  loadSignedIn,
  type SignedOut,
} from "~/lib/api";
import {
  acceptText,
  captureReviewLabel,
  captureReviewPath,
  decisionText,
  evidencePath,
  kindText,
  POLICY_HELP_NOTE,
  policyHintOf,
  runSummary,
} from "~/lib/retrospective";
import type { Route } from "./+types/retrospective.$id";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Weekly retrospective - infra-plane" }];
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => getRetroRun(params.id));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Weekly retrospective</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function RetrospectivePage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <RetrospectiveView loaderData={loaderData as Exclude<typeof loaderData, SignedOut>} />;
}

function RetrospectiveView({ loaderData }: { loaderData: RetroRunView }) {
  const csrf = useCsrf();
  const [run, setRun] = useState<RetroRunView>(loaderData);
  useEffect(() => setRun(loaderData), [loaderData]);

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <Link to="/inbox" className="text-sm text-fg-accent underline-offset-2 hover:underline">
          Inbox
        </Link>
        <h1 className="text-2xl font-semibold">Weekly retrospective</h1>
        <p data-slot="retro-summary" className="text-sm text-muted-foreground">
          {runSummary(run)}
        </p>
        <p className="text-xs text-muted-foreground">
          {formatTime(run.windowFrom)} to {formatTime(run.windowTo)}
        </p>
      </div>
      {run.proposals.length === 0 ? null : (
        <ul className="space-y-4">
          {run.proposals.map((p) => (
            <li key={p.id}>
              <ProposalCard runId={run.id} proposal={p} csrf={csrf} onRun={setRun} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ProposalCard({
  runId,
  proposal: p,
  csrf,
  onRun,
}: {
  runId: string;
  proposal: RetroProposalView;
  csrf: string | null;
  onRun: (run: RetroRunView) => void;
}) {
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = p.state === "open";
  // A tainted proposal shows its text and facts only once opened; the rest show the text at once.
  const showPreview = !p.tainted || opened;

  async function decide(action: () => Promise<{ run: RetroRunView }>) {
    setBusy(true);
    setError(null);
    try {
      onRun((await action()).run);
    } catch (e) {
      setError(gateRefusalText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      data-slot="retro-proposal"
      className="space-y-2 rounded-md border p-4"
      aria-label={p.title}
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="text-base font-semibold">{p.title}</h2>
        <span data-slot="retro-kind" className="text-xs text-muted-foreground">
          {kindText(p.kind)}
        </span>
        {open ? null : (
          <span data-slot="retro-decision" className="text-xs text-muted-foreground">
            {decisionText(p)}
          </span>
        )}
      </div>
      {p.tainted ? (
        <p role="note" className="text-sm text-fg-warning">
          Needs your review
        </p>
      ) : null}
      {showPreview ? (
        <div className="space-y-2">
          <p className="text-sm whitespace-pre-wrap">{p.body}</p>
          <p className="text-xs text-muted-foreground">{acceptText(p)}</p>
          {p.tainted && p.taintReasons.length > 0 ? (
            <ul className="list-disc pl-4 text-xs text-muted-foreground">
              {p.taintReasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {showPreview && policyHintOf(p) !== null ? (
        <PolicyHint hint={policyHintOf(p) as NonNullable<ReturnType<typeof policyHintOf>>} />
      ) : null}
      <details>
        <summary className="cursor-pointer text-sm text-fg-accent">
          Evidence ({p.evidence.length})
        </summary>
        <ul className="mt-1 flex flex-wrap gap-x-3 text-sm">
          {p.evidence.map((e) => (
            <li key={e.seq}>
              <Link
                to={evidencePath(e.seq)}
                className="mono text-fg-accent underline-offset-2 hover:underline"
              >
                #{e.seq}
              </Link>
            </li>
          ))}
        </ul>
      </details>
      {captureReviewPath(p) !== null ? (
        <p className="text-sm">
          <Link
            to={captureReviewPath(p) as string}
            className="text-fg-accent underline-offset-2 hover:underline"
          >
            {captureReviewLabel(p)}
          </Link>
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {open ? (
        <div className="flex flex-wrap gap-2">
          {p.tainted && !opened ? (
            <Button type="button" variant="outline" onClick={() => setOpened(true)}>
              Open preview
            </Button>
          ) : (
            <Button
              type="button"
              disabled={busy}
              onClick={() => void decide(() => acceptRetroProposal(runId, p.id, p.tainted, csrf))}
            >
              Accept
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void decide(() => dismissRetroProposal(runId, p.id, csrf))}
          >
            Dismiss
          </Button>
        </div>
      ) : null}
    </article>
  );
}

/** A hint's explanation and its Cedar snippet in a copyable block. Showing it changes nothing. */
function PolicyHint({ hint }: { hint: { explanation: string; cedar: string } }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(hint.cedar);
      setCopied(true);
      setError(null);
    } catch {
      setError("Copy failed; select the text and copy it yourself.");
    }
  }
  return (
    <div data-slot="retro-policy-hint" className="space-y-2">
      <p className="text-sm whitespace-pre-wrap">{hint.explanation}</p>
      {hint.cedar !== "" ? (
        <div className="space-y-1">
          <section aria-label="Cedar snippet">
            <pre
              data-slot="retro-cedar"
              className="mono overflow-x-auto rounded-md border bg-muted p-3 text-xs"
            >
              <code>{hint.cedar}</code>
            </pre>
          </section>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy snippet"}
            </Button>
            <span className="text-xs text-muted-foreground">
              How to write a policy: {POLICY_HELP_NOTE}
            </span>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          No snippet is offered for this finding. How to write a policy: {POLICY_HELP_NOTE}
        </p>
      )}
    </div>
  );
}
