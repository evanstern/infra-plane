// Capture from a conversation (spec 072 D1): the Capture menu, the draft editor and the
// confirmation, in Ask and in the assistant panel. The menu lists only the kinds this deployment
// configured. The assistant drafts from the conversation; the operator edits; submit puts one
// confirmation on the conversation, shown here with the exact entry or the diff, and settled
// through the same confirmation endpoints as any record write.
import type { CaptureDraft, CaptureKind, CaptureOptions } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@infra-plane/ui/components/ui/dropdown-menu";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { ChevronDown } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { TurnConfirmation } from "~/components/qa-confirmation";
import { useCsrf } from "~/components/vm-actions";
import { ApiError, draftCapture, getCaptureOptions, submitCapture } from "~/lib/api";
import {
  blankDraft,
  type DraftFields,
  draftFrom,
  fieldsOf,
  KIND_LABEL,
  missingOf,
} from "~/lib/capture";
import type { ConfirmationView } from "~/lib/qa-turn";

const errorText = (e: unknown): string =>
  e instanceof ApiError
    ? (e.detail ?? e.message)
    : e instanceof Error
      ? e.message
      : "Unexpected error";

/** What the deployment can capture, read once per page session; null while unknown or on failure. */
let optionsRead: Promise<CaptureOptions | null> | null = null;
const loadOptions = (): Promise<CaptureOptions | null> => {
  optionsRead ??= getCaptureOptions().catch(() => {
    optionsRead = null;
    return null;
  });
  return optionsRead;
};

/** Forgets what was read, for a test that changes the configuration. */
export const resetCaptureOptions = (): void => {
  optionsRead = null;
};

type Step =
  | { step: "idle" }
  | { step: "pick"; kind: "runbook" }
  | { step: "drafting"; kind: CaptureKind }
  | { step: "failed"; kind: CaptureKind; message: string }
  | { step: "edit"; draft: CaptureDraft }
  | { step: "submitted"; answerId: string; confirmation: ConfirmationView; settled: boolean };

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="grid gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
      {hint ? <p className="m-0 text-sm text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** The editor for a drafted entry or file; calls `onSubmit` with the edited draft. */
function DraftEditor({
  draft,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  draft: CaptureDraft;
  busy: boolean;
  error: string | null;
  onSubmit: (draft: CaptureDraft) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState<DraftFields>(() => fieldsOf(draft));
  const set = (key: keyof DraftFields) => (e: { target: { value: string } }) =>
    setF((prev) => ({ ...prev, [key]: e.target.value }));
  const missing = missingOf(draft, f);
  const runbook = draft.kind === "runbook";
  return (
    <form
      data-slot="capture-editor"
      aria-label={`Edit the ${KIND_LABEL[draft.kind].toLowerCase()} draft`}
      className="grid max-w-answer gap-3 rounded-lg border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!missing) onSubmit(draftFrom(draft, f));
      }}
    >
      <h3 className="m-0 text-sm font-semibold">
        {runbook ? "Runbook change" : KIND_LABEL[draft.kind]}: edit before you confirm
      </h3>
      {runbook ? (
        <p className="m-0 text-sm text-muted-foreground" data-slot="capture-target">
          <span className="mono">{draft.repo}</span> on <span className="mono">{draft.base}</span>,{" "}
          <span className="mono">{draft.path}</span>{" "}
          {draft.current === null ? "(a new file)" : "(replaces the file as it is now)"}
        </p>
      ) : null}
      <Field label={runbook ? "Pull request title" : "Title"}>
        {(id) => <Input id={id} value={f.title} maxLength={256} onChange={set("title")} />}
      </Field>
      {draft.kind === "decision" ? (
        <>
          <Field label="Context">
            {(id) => <Textarea id={id} rows={3} value={f.context} onChange={set("context")} />}
          </Field>
          <Field label="Options" hint="One per line.">
            {(id) => <Textarea id={id} rows={3} value={f.options} onChange={set("options")} />}
          </Field>
          <Field label="Choice">
            {(id) => <Input id={id} value={f.choice} maxLength={1000} onChange={set("choice")} />}
          </Field>
          <Field label="Reasons" hint="One per line.">
            {(id) => <Textarea id={id} rows={3} value={f.reasons} onChange={set("reasons")} />}
          </Field>
        </>
      ) : null}
      <Field
        label={runbook ? "Pull request description" : draft.kind === "decision" ? "Notes" : "Body"}
        hint={runbook ? "Sources are kept as links." : "Markdown. Citations are kept as links."}
      >
        {(id) => <Textarea id={id} rows={runbook ? 3 : 6} value={f.body} onChange={set("body")} />}
      </Field>
      {runbook ? (
        <Field label="New content of the file" hint="The confirmation shows the diff.">
          {(id) => (
            <Textarea
              id={id}
              rows={14}
              value={f.content}
              onChange={set("content")}
              className="mono field-sizing-content"
            />
          )}
        </Field>
      ) : (
        <>
          <Field label="Tags" hint="Separated by commas. Akashic also tags the entry's type.">
            {(id) => <Input id={id} value={f.tags} onChange={set("tags")} />}
          </Field>
          {draft.sources.length > 0 ? (
            <p className="m-0 text-sm text-muted-foreground" data-slot="capture-sources">
              {draft.sources.length} {draft.sources.length === 1 ? "source" : "sources"} kept as
              links.
            </p>
          ) : null}
        </>
      )}
      {error ? (
        <p role="alert" className="m-0 text-sm text-destructive" data-slot="capture-error">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy || missing !== null}>
          {busy ? "Preparing..." : "Review"}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        {missing ? <span className="text-sm text-muted-foreground">{missing}</span> : null}
      </div>
    </form>
  );
}

/** Repository and file of a runbook change, before the assistant drafts it. */
function RunbookPicker({
  repos,
  onDraft,
  onCancel,
}: {
  repos: readonly string[];
  onDraft: (repo: string, path: string) => void;
  onCancel: () => void;
}) {
  const [repo, setRepo] = useState(repos[0] ?? "");
  const [path, setPath] = useState("");
  return (
    <form
      data-slot="capture-picker"
      aria-label="Choose the runbook file"
      className="grid max-w-answer gap-3 rounded-lg border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (repo && path.trim()) onDraft(repo, path.trim());
      }}
    >
      <h3 className="m-0 text-sm font-semibold">Runbook change: which file?</h3>
      <Field label="Repository">
        {(id) => (
          <select
            id={id}
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-base md:text-sm"
          >
            {repos.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="File path" hint="For example runbooks/restore.md. A new path creates the file.">
        {(id) => (
          <Input
            id={id}
            value={path}
            maxLength={500}
            placeholder="runbooks/restore.md"
            onChange={(e) => setPath(e.target.value)}
          />
        )}
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={!repo || path.trim() === ""}>
          Draft the change
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * The Capture menu of a conversation, and what it opens. Rendered after the last answered turn;
 * nothing shows when the deployment configures no capture kind. `answerId` is the turn the
 * confirmation rides on.
 */
export function CaptureFlow({
  conversationId,
  answerId,
}: {
  conversationId: string;
  answerId: string;
}) {
  const csrf = useCsrf();
  const [options, setOptions] = useState<CaptureOptions | null>(null);
  const [state, setState] = useState<Step>({ step: "idle" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void loadOptions().then((o) => {
      if (live) setOptions(o);
    });
    return () => {
      live = false;
    };
  }, []);

  if (!options || options.kinds.length === 0) return null;

  async function draft(kind: CaptureKind, extra: { repo?: string; path?: string } = {}) {
    setState({ step: "drafting", kind });
    setError(null);
    try {
      setState({
        step: "edit",
        draft: await draftCapture(conversationId, { kind, ...extra }, csrf),
      });
    } catch (e) {
      setState({ step: "failed", kind, message: errorText(e) });
    }
  }

  async function submit(edited: CaptureDraft) {
    setBusy(true);
    setError(null);
    try {
      const out = await submitCapture(conversationId, { answerId, draft: edited }, csrf);
      setState({
        step: "submitted",
        answerId: out.answerId,
        confirmation: out.confirmation,
        settled: false,
      });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const reset = () => {
    setState({ step: "idle" });
    setError(null);
  };
  const choose = (kind: CaptureKind) => {
    if (kind === "runbook") setState({ step: "pick", kind });
    else void draft(kind);
  };

  return (
    <section data-slot="capture" aria-label="Capture" className="mt-4 grid max-w-answer gap-3">
      {state.step === "idle" || (state.step === "submitted" && state.settled) ? (
        <div className="flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" data-slot="capture-menu">
                Capture
                <ChevronDown aria-hidden className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {options.kinds.map((k) => (
                <DropdownMenuItem key={k} onSelect={() => choose(k)}>
                  {KIND_LABEL[k]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <p className="m-0 text-sm text-muted-foreground">
            Keep what this conversation found: nothing is written until you confirm.
          </p>
        </div>
      ) : null}
      {state.step === "pick" ? (
        <RunbookPicker
          repos={options.repos}
          onCancel={reset}
          onDraft={(repo, path) => void draft("runbook", { repo, path })}
        />
      ) : null}
      {state.step === "drafting" ? (
        <p role="status" className="m-0 text-sm text-muted-foreground" data-slot="capture-drafting">
          Drafting the {KIND_LABEL[state.kind].toLowerCase()} from this conversation...
        </p>
      ) : null}
      {state.step === "failed" ? (
        <div className="grid gap-2">
          <p role="alert" className="m-0 text-sm text-destructive" data-slot="capture-error">
            {state.message}
          </p>
          <div className="flex gap-2">
            {state.kind !== "runbook" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setState({ step: "edit", draft: blankDraft(state.kind as "lesson" | "decision") })
                }
              >
                Write it yourself
              </Button>
            ) : null}
            <Button type="button" variant="ghost" size="sm" onClick={reset}>
              Close
            </Button>
          </div>
        </div>
      ) : null}
      {state.step === "edit" ? (
        <DraftEditor
          draft={state.draft}
          busy={busy}
          error={error}
          onSubmit={(d) => void submit(d)}
          onCancel={reset}
        />
      ) : null}
      {state.step === "submitted" ? (
        <div data-slot="capture-confirmation">
          <TurnConfirmation
            answerId={state.answerId}
            confirmation={state.confirmation}
            onChange={(view) =>
              setState((prev) =>
                prev.step === "submitted"
                  ? { ...prev, confirmation: view, settled: view.state !== "pending" }
                  : prev,
              )
            }
          />
        </div>
      ) : null}
    </section>
  );
}
