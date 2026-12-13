import type { StatusNoteView } from "@infra-plane/contracts";
import { HOUSEHOLD_NOTE_MAX } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useEffect, useId, useState } from "react";
import { useCsrf } from "~/components/vm-actions";
import { deleteStatusNote, getStatusNote, putStatusNote } from "~/lib/api";
import { isoFromLocalInput, localInputValue, noteSummary } from "~/lib/household";

/**
 * The "Status note" control of the service page (spec 133): the one line the household status page
 * shows as the reason a service is slow or down. Set, replace or clear it, and optionally say when
 * it stops showing. Each save is an audited record write; only an operator may make it.
 */
export function StatusNoteControl({ service }: { service: string }) {
  const csrf = useCsrf();
  const uid = useId();
  const [note, setNote] = useState<StatusNoteView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState("");
  const [expires, setExpires] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const show = (n: StatusNoteView | null) => {
    setNote(n);
    setText(n?.text ?? "");
    setExpires(localInputValue(n?.expiresAt ?? null));
  };

  useEffect(() => {
    let live = true;
    getStatusNote(service).then(
      (r) => {
        if (!live) return;
        setNote(r.note);
        setText(r.note?.text ?? "");
        setExpires(localInputValue(r.note?.expiresAt ?? null));
        setLoaded(true);
      },
      () => live && setLoaded(true),
    );
    return () => {
      live = false;
    };
  }, [service]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      show(
        await putStatusNote(
          service,
          { text: text.trim(), expiresAt: isoFromLocalInput(expires) },
          csrf,
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    setError(null);
    setBusy(true);
    try {
      await deleteStatusNote(service, csrf);
      show(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Status note" className="space-y-2 rounded-md border p-4">
      <h2 className="text-base font-semibold">Status note</h2>
      <p className="text-sm text-muted-foreground">
        One plain line the household status page shows as the reason this service is slow or down.
        Never put a host, an address or an error in it.
      </p>
      {loaded ? <p className="text-sm">{noteSummary(note)}</p> : null}
      {note ? (
        <p className="text-xs text-muted-foreground">
          Set {formatTime(note.setAt)} by {note.setBy}
          {note.expiresAt ? `; expires ${formatTime(note.expiresAt)}` : ""}.
        </p>
      ) : null}
      <form aria-label="Status note form" onSubmit={save} className="space-y-3" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-text`}>Note</Label>
          <Input
            id={`${uid}-text`}
            value={text}
            maxLength={HOUSEHOLD_NOTE_MAX}
            onChange={(e) => setText(e.target.value)}
            placeholder="Slower than usual while the nightly update runs."
          />
          <p className="text-xs text-muted-foreground">
            {text.length} of {HOUSEHOLD_NOTE_MAX} characters.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-expires`}>Stop showing it at (optional)</Label>
          <Input
            id={`${uid}-expires`}
            type="datetime-local"
            value={expires}
            onChange={(e) => setExpires(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={busy || text.trim() === ""}>
            {note ? "Replace note" : "Set note"}
          </Button>
          {note ? (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={clear}>
              Clear note
            </Button>
          ) : null}
          <span className="text-xs text-muted-foreground">Saving is a write: it is audited.</span>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </form>
    </section>
  );
}
