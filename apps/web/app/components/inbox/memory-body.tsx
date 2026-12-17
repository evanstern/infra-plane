// The evidence bodies of memory.proposed and memory.expiring (spec 179 D5, D6). Each reads the
// note itself from the memory API. A proposed note is accepted here only when nothing marked it;
// a tainted one is opened on /memory first, a blocked one is dropped. Expiring notes get Renew;
// "Let expire" dismisses the item and the notes simply lapse.
import { MEMORY_EXPIRING_DAYS, type MemoryNote, memoryNoteHref } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { NoteActions } from "~/components/memory/note-actions";
import { useCsrf } from "~/components/vm-actions";
import { gateRefusalText, getMemoryNote, type InboxItem, listMemoryNotes } from "~/lib/api";
import { dayOf, daysUntil, memoryReviewOf, reviewText } from "~/lib/memory";

export function MemoryProposedBody({ item }: { item: InboxItem }) {
  const csrf = useCsrf();
  const id = item.id.slice("memory.proposed:".length);
  const [note, setNote] = useState<MemoryNote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    getMemoryNote(id).then(
      (n) => live && setNote(n),
      (e) => live && setError(gateRefusalText(e)),
    );
    return () => {
      live = false;
    };
  }, [id]);

  if (error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  if (!note) return <p className="text-sm text-muted-foreground">Loading...</p>;
  const review = memoryReviewOf(note);
  return (
    <section data-slot="memory-proposed" className="space-y-2 text-sm">
      <h3 className="font-semibold">
        {review === "clean" ? "Proposed note" : "Needs your review"}
      </h3>
      <p className="m-0 text-muted-foreground">{reviewText(review)}</p>
      {review === "clean" ? (
        <blockquote className="m-0 border-l-2 pl-3">
          <p className="m-0 font-semibold">{note.title}</p>
          <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{note.body}</p>
        </blockquote>
      ) : null}
      {done ? (
        <p role="status" className="m-0">
          {done}
        </p>
      ) : (
        <NoteActions
          note={note}
          csrf={csrf}
          opened={false}
          openHref={memoryNoteHref(note.id)}
          onChanged={(c) => setDone(c.note ? "Accepted." : "Dropped.")}
        />
      )}
      <p className="m-0">
        <Link to={memoryNoteHref(note.id)} className="underline underline-offset-2">
          Open on the memory page
        </Link>
      </p>
    </section>
  );
}

export function MemoryExpiringBody(_: { item: InboxItem }) {
  const csrf = useCsrf();
  const [notes, setNotes] = useState<MemoryNote[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const page = await listMemoryNotes("accepted");
      setNotes(
        page.items.filter((n) => {
          const d = daysUntil(n.expiresAt);
          return d !== null && d <= MEMORY_EXPIRING_DAYS;
        }),
      );
    } catch (e) {
      setError(gateRefusalText(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  if (!notes) return <p className="text-sm text-muted-foreground">Loading...</p>;
  if (notes.length === 0) {
    return <p className="text-sm text-muted-foreground">No note expires soon any more.</p>;
  }
  return (
    <section data-slot="memory-expiring" className="space-y-2 text-sm">
      <ul className="m-0 list-none space-y-3 p-0">
        {notes.map((n) => (
          <li key={n.id} className="space-y-1">
            <p className="m-0">
              <span className="font-semibold">{n.title}</span>{" "}
              <span className="text-muted-foreground">expires {dayOf(n.expiresAt)}</span>
            </p>
            <NoteActions
              note={n}
              csrf={csrf}
              opened
              allowRenew
              onChanged={() => void load()}
              onUndone={() => void load()}
            />
          </li>
        ))}
      </ul>
      <p className="m-0 text-xs text-muted-foreground">
        To let a note expire, do nothing: use Dismiss on the item and it lapses on its date.
      </p>
    </section>
  );
}
