// Accept, Drop, Renew and Undo for one note (spec 179 D3, D5). Accept always shows the exact note
// first and asks once; Undo stays on offer for the 15 minutes the server allows.
import type { MemoryChange, MemoryNote } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useState } from "react";
import { Link } from "react-router";
import {
  acceptMemoryNote,
  dropMemoryNote,
  gateRefusalText,
  renewMemoryNote,
  undoMemoryChange,
} from "~/lib/api";
import { acceptConfirmText, memoryReviewOf, timeOf } from "~/lib/memory";

export type NoteActionsProps = {
  note: MemoryNote;
  csrf: string | null;
  /** True once the operator has seen the full note and its provenance. */
  opened: boolean;
  /** Called with the note after a change, or null after a drop; `refresh` reloads the lists. */
  onChanged: (change: MemoryChange) => void;
  onUndone?: (note: MemoryNote) => void;
  /** Offers Renew (the page, the expiring item). */
  allowRenew?: boolean;
  /** Where Open leads when the note is not yet opened (the Inbox body); omit on the page. */
  openHref?: string;
};

export function NoteActions({
  note,
  csrf,
  opened,
  onChanged,
  onUndone,
  allowRenew,
  openHref,
}: NoteActionsProps) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ token: string; until: string } | null>(null);
  const review = memoryReviewOf(note);

  async function run(act: () => Promise<MemoryChange>) {
    setBusy(true);
    setError(null);
    try {
      const change = await act();
      setConfirming(false);
      setUndo(change.undo);
      onChanged(change);
    } catch (e) {
      setError(gateRefusalText(e));
    } finally {
      setBusy(false);
    }
  }

  async function doUndo(token: string) {
    setBusy(true);
    setError(null);
    try {
      const restored = await undoMemoryChange(note.id, token, csrf);
      setUndo(null);
      onUndone?.(restored);
    } catch (e) {
      setError(gateRefusalText(e));
    } finally {
      setBusy(false);
    }
  }

  const canAccept = note.state === "pending" && review !== "blocked";
  const needsOpen = review === "needs-review" && !opened;

  return (
    <div data-slot="memory-actions" className="space-y-2">
      {confirming ? (
        <fieldset aria-label="Confirm accept" className="m-0 space-y-2 rounded-md border p-3">
          <p className="m-0 text-sm">{acceptConfirmText}</p>
          <blockquote className="m-0 border-l-2 pl-3 text-sm">
            <p className="m-0 font-semibold">{note.title}</p>
            <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{note.body}</p>
          </blockquote>
          <div className="flex gap-2">
            <Button
              type="button"
              disabled={busy}
              onClick={() => void run(() => acceptMemoryNote(note.id, note.version, opened, csrf))}
            >
              Confirm accept
            </Button>
            <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </fieldset>
      ) : (
        <div className="flex flex-wrap gap-2">
          {canAccept && !needsOpen ? (
            <Button type="button" disabled={busy} onClick={() => setConfirming(true)}>
              Accept
            </Button>
          ) : null}
          {canAccept && needsOpen && openHref ? (
            <Link
              to={openHref}
              className="inline-flex items-center text-sm text-fg-accent underline-offset-2 hover:underline"
            >
              Open to review
            </Link>
          ) : null}
          {note.state === "pending" ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void run(() => dropMemoryNote(note.id, note.version, csrf))}
            >
              Drop
            </Button>
          ) : null}
          {allowRenew && note.state !== "pending" ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void run(() => renewMemoryNote(note.id, note.version, csrf))}
            >
              Renew
            </Button>
          ) : null}
        </div>
      )}
      {undo ? (
        <p role="status" className="m-0 text-sm">
          Done.{" "}
          <button
            type="button"
            disabled={busy}
            className="text-fg-accent underline-offset-2 hover:underline"
            onClick={() => void doUndo(undo.token)}
          >
            Undo
          </button>{" "}
          <span className="text-xs text-muted-foreground">until {timeOf(undo.until)} UTC</span>
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
