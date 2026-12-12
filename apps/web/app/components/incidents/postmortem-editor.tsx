// The postmortem draft of an incident (spec 066 D9, D10): seven sections the operator edits, the
// sources the draft cites, and Filing. Filing is a record write: it shows what it will write and
// where first, and replacing a filed postmortem asks again. Nothing is filed without the operator.
import {
  type PostmortemSection,
  type PostmortemView,
  postmortemUrnOf,
} from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Label } from "@infra-plane/ui/components/ui/label";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useEffect, useId, useState } from "react";
import { editPostmortem, filePostmortem, unfilePostmortem } from "~/lib/api";
import { dirtySections } from "~/lib/incidents";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

const textsOf = (sections: readonly PostmortemSection[]): Record<string, string> =>
  Object.fromEntries(sections.map((s) => [s.id, s.body]));

export function PostmortemEditor({
  incidentId,
  draft,
  csrf,
  onChange,
}: {
  incidentId: string;
  draft: PostmortemView;
  csrf: string | null;
  onChange: (next: PostmortemView) => void;
}) {
  const uid = useId();
  const [texts, setTexts] = useState(() => textsOf(draft.sections));
  const [confirming, setConfirming] = useState<"file" | "unfile" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // A newer saved version replaces the texts; edits in progress survive a re-render of the same one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the saved version only
  useEffect(() => {
    setTexts(textsOf(draft.sections));
  }, [draft.version]);

  const dirty = dirtySections(draft.sections, texts);
  const urn = postmortemUrnOf(incidentId);

  async function save(): Promise<PostmortemView | null> {
    try {
      const next = await editPostmortem(
        incidentId,
        {
          sections: dirty.map((id) => ({ id, body: texts[id] ?? "" })),
          expectedVersion: draft.version,
        },
        csrf,
      );
      onChange(next);
      return next;
    } catch (e) {
      setError(messageOf(e));
      return null;
    }
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }

  const onSave = () =>
    run(async () => {
      if ((await save()) !== null) setNotice("Draft saved.");
    });

  const onFile = () =>
    run(async () => {
      if (dirty.length > 0 && (await save()) === null) return;
      try {
        const next = await filePostmortem(
          incidentId,
          { confirmReplace: draft.filed !== null },
          csrf,
        );
        onChange(next);
        setConfirming(null);
        setNotice(`Filed as ${next.filed?.urn ?? urn}.`);
      } catch (e) {
        setError(messageOf(e));
      }
    });

  const onUnfile = () =>
    run(async () => {
      try {
        onChange(await unfilePostmortem(incidentId, csrf));
        setConfirming(null);
        setNotice("The filed postmortem was removed from the store. The draft is kept.");
      } catch (e) {
        setError(messageOf(e));
      }
    });

  return (
    <div className="grid gap-4" data-slot="postmortem-editor">
      {draft.note ? <p className="text-sm text-fg-muted">{draft.note}</p> : null}
      <p className="text-sm text-fg-muted">
        {draft.origin === "model" ? "Drafted by the assistant" : "Drafted from a template"}{" "}
        {formatTime(draft.draftedAt)}
        {draft.editedAt ? `, edited ${formatTime(draft.editedAt)}` : ""}. Each sentence cites a
        source as [S1] or is marked [inferred].
      </p>

      <form
        aria-label="Postmortem draft"
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void onSave();
        }}
      >
        {draft.sections.map((section) => {
          const inferred = section.sentences.filter((s) => s.inferred).length;
          return (
            <div key={section.id} className="grid gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor={`${uid}-${section.id}`}>{section.title}</Label>
                {inferred > 0 ? (
                  <StatusBadge family="Provenance" state="inferred" count={inferred} />
                ) : null}
              </div>
              <Textarea
                id={`${uid}-${section.id}`}
                rows={Math.min(12, Math.max(3, (texts[section.id] ?? "").split("\n").length + 1))}
                value={texts[section.id] ?? ""}
                onChange={(e) => setTexts((t) => ({ ...t, [section.id]: e.target.value }))}
              />
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="outline" disabled={busy || dirty.length === 0}>
            Save draft
          </Button>
          <Button
            type="button"
            disabled={busy || !draft.filing.available}
            onClick={() => setConfirming("file")}
          >
            {draft.filed ? "File again" : "File postmortem"}
          </Button>
          {draft.filed ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirming("unfile")}
            >
              Unfile
            </Button>
          ) : null}
        </div>
        {draft.filing.available ? null : (
          <p className="text-sm text-fg-muted">
            Filing is not available: {draft.filing.reason ?? "no knowledge store is configured."}{" "}
            The draft stays here and can still be edited.
          </p>
        )}
      </form>

      {confirming === "file" ? (
        <section
          aria-label="File postmortem"
          className="grid max-w-xl gap-3 rounded-md border bg-card p-3"
        >
          <h3 className="text-sm font-semibold">
            {draft.filed ? "Replace the filed postmortem" : "File postmortem"}
          </h3>
          <p className="text-sm">
            This writes the draft to the knowledge store{" "}
            {draft.filing.store ? <span className="mono">{draft.filing.store}</span> : null} as{" "}
            <span className="mono">{urn}</span>, tagged <span className="mono">postmortem</span>, so
            it can be cited.
            {dirty.length > 0 ? " Your unsaved edits are saved first." : ""}
            {draft.filed
              ? " The filed record is deleted first and then written again from this draft."
              : " Undo removes the filed record from the store."}
          </p>
          <div className="flex gap-2">
            <Button type="button" disabled={busy} onClick={() => void onFile()}>
              {draft.filed ? "Replace filed postmortem" : "File it"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirming(null)}
            >
              Cancel
            </Button>
          </div>
        </section>
      ) : null}
      {confirming === "unfile" ? (
        <section
          aria-label="Unfile postmortem"
          className="grid max-w-xl gap-3 rounded-md border bg-card p-3"
        >
          <p className="text-sm">
            This deletes <span className="mono">{draft.filed?.urn}</span> from the knowledge store.
            The draft stays here.
          </p>
          <div className="flex gap-2">
            <Button type="button" disabled={busy} onClick={() => void onUnfile()}>
              Remove from the store
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirming(null)}
            >
              Cancel
            </Button>
          </div>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm">
          {notice}
        </p>
      ) : null}

      {draft.filed ? (
        <p className="text-sm" data-slot="postmortem-filed">
          <span className="font-medium">Filed</span> {formatTime(draft.filed.filedAt)} to{" "}
          <span className="mono">{draft.filed.store}</span> as{" "}
          <span className="mono">{draft.filed.urn}</span>.
        </p>
      ) : null}

      {draft.sources.length > 0 ? (
        <section className="space-y-1">
          <h3 className="text-sm font-semibold">Sources</h3>
          <ul aria-label="Sources" className="text-sm">
            {draft.sources.map((s) => (
              <li key={s.handle}>
                <span className="mono">{s.handle}</span> {s.label}{" "}
                <span className="text-fg-muted">
                  ({s.kind}, {formatTime(s.at)})
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
