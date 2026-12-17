// "Make eval case" (spec 176 D3): turns an answered question, a rejected plan or a refused tool
// step into a draft eval case, opens it in a JSON editor with the golden case schema's problems
// shown inline, and adds it to a named set (when its file is writable and the operator confirms)
// or offers it as a download. The text of a conversation stays in the draft record and in the
// deployment's own set files; this component never sends it anywhere else.
import { type CreateEvalDraftRequest, evalDraftIssues } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Label } from "@infra-plane/ui/components/ui/label";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { useEffect, useState } from "react";
import { RowDialog } from "~/components/settings/settings-row";
import { useCsrf } from "~/components/vm-actions";
import {
  ApiError,
  addEvalDraft,
  createEvalDraft,
  type EvalDraftView,
  putEvalDraft,
} from "~/lib/api";

/** The case as the editor shows it: formatted JSON, two-space indents. */
export const formatCase = (c: unknown): string => `${JSON.stringify(c, null, 2)}\n`;

/** Reads the editor's text: the case object, or the reason it is not one. */
export const parseCaseText = (
  text: string,
): { ok: true; value: Record<string, unknown> } | { ok: false; message: string } => {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "not valid JSON" };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, message: "the case must be one JSON object" };
  }
  return { ok: true, value: raw as Record<string, unknown> };
};

const errorText = (e: unknown): string =>
  e instanceof ApiError ? (e.detail ?? e.message) : e instanceof Error ? e.message : "Failed";

/** The editor of one draft: formatted JSON, inline problems, save, add to a set, download. */
export function EvalDraftEditor({
  draft,
  onDraft,
}: {
  draft: EvalDraftView;
  onDraft: (d: EvalDraftView) => void;
}) {
  const csrf = useCsrf();
  const [text, setText] = useState(() => formatCase(draft.case));
  const [saved, setSaved] = useState(() => formatCase(draft.case));
  const [set, setSet] = useState(draft.writableSets[0] ?? "");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const parsed = parseCaseText(text);
  const issues = parsed.ok ? evalDraftIssues(parsed.value) : [];
  const dirty = text !== saved;
  const valid = parsed.ok && issues.length === 0;

  async function save(): Promise<EvalDraftView | null> {
    if (!parsed.ok) return null;
    setBusy(true);
    setFailure(null);
    setMessage(null);
    try {
      const next = await putEvalDraft(
        draft.id,
        { case: parsed.value, expectedVersion: draft.version },
        csrf,
      );
      const formatted = formatCase(next.case);
      setText(formatted);
      setSaved(formatted);
      onDraft(next);
      setMessage("Draft saved.");
      return next;
    } catch (e) {
      setFailure(errorText(e));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    const current = dirty ? await save() : draft;
    if (!current || current.issues.length > 0) return;
    setBusy(true);
    setFailure(null);
    setMessage(null);
    try {
      const out = await addEvalDraft(current.id, { set, expectedVersion: current.version }, csrf);
      onDraft(out.draft);
      setConfirm(false);
      setMessage(`Added to set "${out.set.name}", which now has ${out.set.caseCount} cases.`);
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function download() {
    const body = parsed.ok ? formatCase(parsed.value) : text;
    const url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${String(draft.case.id ?? "eval-case")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const writable = draft.writableSets;
  return (
    <div data-slot="eval-draft" className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        {draft.kind === "answer"
          ? "An answer case: the question, whether to answer or abstain, and the items an answer must cite."
          : "A task case: the prompt, a minefield on the call that was refused, and an empty expect to fill in."}{" "}
        It stays a record until you add it to a set file of your own; it never goes in the
        repository's golden sets.
      </p>
      <Label htmlFor={`draft-json-${draft.id}`}>Case JSON</Label>
      <Textarea
        id={`draft-json-${draft.id}`}
        aria-label="Case JSON"
        aria-invalid={!valid}
        spellCheck={false}
        className="min-h-72 font-mono text-xs"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setMessage(null);
        }}
      />
      <div data-slot="draft-issues" aria-live="polite" className="text-sm">
        {!parsed.ok ? (
          <p role="alert" className="text-destructive">
            Not valid JSON: {parsed.message}
          </p>
        ) : issues.length > 0 ? (
          <ul role="alert" className="grid gap-1 text-destructive">
            {issues.map((i) => (
              <li key={`${i.path}:${i.message}`}>
                <span className="font-mono">{i.path || "(case)"}</span>: {i.message}
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="text-muted-foreground">
            The case is valid.
          </p>
        )}
      </div>
      {draft.addedTo ? (
        <p role="status" className="text-sm" data-slot="draft-added">
          Added to set "{draft.addedTo.set}".
        </p>
      ) : null}
      {writable.length > 0 ? (
        <div className="grid gap-2 rounded-md border p-3" data-slot="draft-add">
          <Label htmlFor={`draft-set-${draft.id}`}>Add to set</Label>
          <select
            id={`draft-set-${draft.id}`}
            className="h-9 rounded-md border bg-transparent px-2 text-sm"
            value={set}
            onChange={(e) => setSet(e.target.value)}
          >
            {writable.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirm}
              onChange={(e) => setConfirm(e.target.checked)}
            />
            Write this case into the file of set "{set}"
          </label>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground" data-slot="draft-download-hint">
          No set file can be written here. Download the case and add it to your own set file
          (IP_EVAL_SETS).
        </p>
      )}
      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={busy || !parsed.ok || !dirty}
          onClick={() => void save()}
        >
          Save draft
        </Button>
        {writable.length > 0 ? (
          <Button
            type="button"
            disabled={busy || !valid || !confirm || set === ""}
            onClick={() => void add()}
          >
            Add to set
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={download}>
          Download
        </Button>
      </div>
    </div>
  );
}

/** Makes the draft when it mounts and shows it in a dialog, or why it could not be made. */
function DraftDialog({ from, onClose }: { from: CreateEvalDraftRequest; onClose: () => void }) {
  const csrf = useCsrf();
  const [draft, setDraft] = useState<EvalDraftView | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: one draft per opening; `from` and `csrf` are fixed for it
  useEffect(() => {
    let live = true;
    createEvalDraft(from, csrf).then(
      (d) => live && setDraft(d),
      (e) => live && setFailure(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, []);
  return (
    <RowDialog open onClose={onClose} title="Draft eval case" wide>
      {draft ? (
        <EvalDraftEditor draft={draft} onDraft={setDraft} />
      ) : failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          Making the draft...
        </p>
      )}
    </RowDialog>
  );
}

/**
 * The "Make eval case" button: opens a dialog that makes the draft from `from` and edits it.
 * Nothing is stored beyond the draft record until the operator adds it to a set. The dialog (and
 * its session hooks) mounts on the click, so the button itself costs nothing on a page.
 */
export function MakeEvalCaseButton({
  from,
  label = "Make eval case",
  size = "sm",
}: {
  from: CreateEvalDraftRequest;
  label?: string;
  size?: "sm" | "default";
}) {
  const [open, setOpen] = useState(false);
  return (
    <span data-slot="make-eval-case" className="inline-flex flex-col gap-1">
      <Button type="button" variant="outline" size={size} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open ? <DraftDialog from={from} onClose={() => setOpen(false)} /> : null}
    </span>
  );
}
