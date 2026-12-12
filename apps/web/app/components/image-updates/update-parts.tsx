// The pieces of image updates (spec 075) the Updates page, the stack's Updates section and the
// Inbox evidence share: the summary (marked as the model's, with its notes link), the proposal link
// and the "Open bump PR" action with its confirm card. Release notes and summaries are third-party
// or model text: shown as plain text, never as markup, and a link is followed only when it is an
// http(s) address. No credential is in anything shown here.
import type { CaptureSubmitResponse } from "@infra-plane/contracts";
import { Badge } from "@infra-plane/ui/components/ui/badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useState } from "react";
import { Link } from "react-router";
import { TurnConfirmation } from "~/components/qa-confirmation";
import { useCsrf } from "~/components/vm-actions";
import { type ImageUpdateView, proposeImageBump } from "~/lib/api";
import { safeHref, stacksOf, typeWord } from "~/lib/image-updates";

/** The raw notes are shown cut when there is no summary. */
const NOTES_CUT = 1200;

const cut = (text: string): string =>
  text.length <= NOTES_CUT ? text : `${text.slice(0, NOTES_CUT - 1).trimEnd()}…`;

/** A link to the release notes the summary (or the raw text) came from; nothing when none is safe. */
export function NotesLink({ url }: { url: string | null }) {
  const href = safeHref(url);
  if (href === null) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="underline underline-offset-2"
    >
      Release notes
    </a>
  );
}

/**
 * The changelog summary: marked as written by the model and naming it, with the notes link. Without
 * a summary the raw notes are shown cut, or "No release notes".
 */
export function UpdateSummary({ update }: { update: ImageUpdateView }) {
  const { summary, notes } = update;
  if (summary) {
    return (
      <div data-slot="update-summary" className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">
          Summary by the model ({summary.model})
        </p>
        <p className="text-sm whitespace-pre-line">{summary.text}</p>
        <p className="text-sm">
          <NotesLink url={notes.url} />
        </p>
      </div>
    );
  }
  if (notes.text !== null && notes.text.trim() !== "") {
    return (
      <div data-slot="update-summary" className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">Release notes (cut)</p>
        <p className="text-sm whitespace-pre-line">{cut(notes.text.trim())}</p>
        <p className="text-sm">
          <NotesLink url={notes.url} />
        </p>
      </div>
    );
  }
  return (
    <p data-slot="update-summary" className="text-sm text-muted-foreground">
      No release notes
      {safeHref(notes.url) === null ? "." : "; "}
      <NotesLink url={notes.url} />
    </p>
  );
}

/** The pull request that carries the update: "Review pull request", with its state. */
export function ProposalLink({ update }: { update: ImageUpdateView }) {
  const p = update.proposal;
  if (p === null) return null;
  const href = safeHref(p.url);
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm">
      {href === null ? (
        <span>Pull request #{p.number}</span>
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
        {p.repo}#{p.number}
      </span>
      <Badge variant="outline">{p.state}</Badge>
    </p>
  );
}

/** Where the update is used: each stack links to its page. */
export function StackLinks({ update }: { update: ImageUpdateView }) {
  const stacks = stacksOf(update);
  if (stacks.length === 0) return <span className="text-muted-foreground">no declared stack</span>;
  return (
    <>
      {stacks.map((key, i) => (
        <span key={key}>
          {i > 0 ? ", " : ""}
          <Link
            to={`/estate/stacks/${encodeURIComponent(key)}`}
            className="mono underline underline-offset-2"
          >
            {key}
          </Link>
        </span>
      ))}
    </>
  );
}

/**
 * "Open bump PR": prepares the confirm card (the file diff) and shows it through the existing
 * confirmation. Nothing is written until the operator confirms; a confirmed card tells the page,
 * which reads again so the update then shows "Review pull request".
 */
export function BumpAction({
  update,
  onOpened,
}: {
  update: ImageUpdateView;
  /** Told when the pull request was opened, so the caller can read the findings again. */
  onOpened?: () => void;
}) {
  const csrf = useCsrf();
  const [card, setCard] = useState<CaptureSubmitResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function prepare() {
    setBusy(true);
    setError(null);
    try {
      setCard(await proposeImageBump(update.id, csrf));
    } catch (e) {
      setError(e instanceof Error ? e.message : "The pull request could not be prepared");
    } finally {
      setBusy(false);
    }
  }

  if (card !== null) {
    return (
      <div data-slot="bump-card" className="space-y-2">
        <TurnConfirmation
          answerId={card.answerId}
          confirmation={card.confirmation}
          onChange={(view) => {
            if (view.state === "confirmed") onOpened?.();
            if (view.state === "cancelled") setCard(null);
          }}
        />
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <Button type="button" size="sm" disabled={busy} onClick={() => void prepare()}>
        Open bump PR
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** One update: tags, type, stacks, the summary, and its next action. */
export function UpdateCard({
  update,
  selected = false,
  onOpened,
}: {
  update: ImageUpdateView;
  selected?: boolean;
  onOpened?: () => void;
}) {
  return (
    <article
      data-slot="update-card"
      aria-label={`${update.image} ${update.current} to ${update.candidate}`}
      aria-current={selected ? "true" : undefined}
      className={`space-y-2 rounded-md border p-3 ${selected ? "border-primary" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mono text-sm font-semibold">{update.image}</h3>
        <span className="mono text-sm">
          {update.current} → {update.candidate}
        </span>
        <Badge variant="outline">{typeWord(update)}</Badge>
        {update.stale ? <Badge variant="secondary">last result kept</Badge> : null}
      </div>
      <p className="text-sm text-muted-foreground">
        Used by <StackLinks update={update} />
        {update.sourceIds.length > 0 ? <> · from {update.sourceIds.join(", ")}</> : null}
      </p>
      {update.absorbedBy ? (
        <p className="text-sm">
          A pending deploy plan for <span className="mono">{update.absorbedBy.stack}</span> carries
          this update:{" "}
          <Link
            to={`/plans/${encodeURIComponent(update.absorbedBy.planId)}`}
            className="underline underline-offset-2"
          >
            open the plan
          </Link>
          .
        </p>
      ) : null}
      <UpdateSummary update={update} />
      <ProposalLink update={update} />
      {update.canBump ? <BumpAction update={update} {...(onOpened ? { onOpened } : {})} /> : null}
    </article>
  );
}
