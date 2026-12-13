// The Wikis add/edit form (spec 121 D2): a folder wiki is a name, a label, the folder inside the
// container and how its version is set. No secret input exists here. A save carries the record
// version the editor saw; a conflict keeps the form open with the edits.
import type { WikiView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { useId, useState } from "react";
import { ApiError, putWiki } from "~/lib/api";
import { fieldsFromForm, formFromWiki, type WikiFormState } from "~/lib/wikis";

export const WIKIS_DOCS = "docs/wikis.md";

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function WikiForm({
  initial,
  csrf,
  onSaved,
  onCancel,
  onReload,
}: {
  /** The wiki being edited; null adds a wiki. */
  initial: WikiView | null;
  csrf: string | null;
  onSaved: () => void;
  onCancel: () => void;
  /** Called by "Reload" after a conflict, to refetch the list. */
  onReload: () => void;
}) {
  const uid = useId();
  const id = (f: string) => `${uid}-${f}`;
  const [form, setForm] = useState<WikiFormState>(() => formFromWiki(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof WikiFormState>(key: K, value: WikiFormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const text = (key: "name" | "label" | "path" | "value") => ({
    id: id(key),
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.target.value),
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": errors[key] ? `${id(key)}-error` : undefined,
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    setConflict(false);
    const result = fieldsFromForm(form, initial);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await putWiki(
        initial?.name ?? form.name.trim(),
        result.fields,
        initial?.recordVersion ?? null,
        csrf,
      );
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.code === "wiki.conflict") {
        setConflict(true);
      } else {
        setFailure(e instanceof Error ? e.message : "Unexpected error");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form aria-label="Wiki" onSubmit={submit} className="space-y-4" noValidate>
      {conflict ? (
        <div role="alert" className="space-y-2 rounded-md border border-destructive p-3 text-sm">
          <p className="font-medium text-destructive">Someone changed this wiki; reload</p>
          <p>Your edits are still in the form.</p>
          <Button type="button" variant="outline" size="sm" onClick={onReload}>
            Reload
          </Button>
        </div>
      ) : null}
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id={id("name")}
          label="Name"
          error={errors.name}
          hint="Lower-case words joined by hyphens. The assistant addresses the wiki by this name."
        >
          <Input {...text("name")} disabled={initial !== null} placeholder="lab-wiki" />
        </Field>
        <Field id={id("label")} label="Label" error={errors.label} hint="Shown in citations.">
          <Input {...text("label")} placeholder="Lab wiki" />
        </Field>
        <Field
          id={id("path")}
          label="Folder"
          error={errors.path}
          hint={
            <>
              The folder inside the container that holds INDEX.md and the notes. Mount it first; see{" "}
              <a href={WIKIS_DOCS} className="underline underline-offset-2">
                docs/wikis.md
              </a>
              .
            </>
          }
        >
          <Input {...text("path")} placeholder="/wikis/lab" autoComplete="off" />
        </Field>
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">Version</legend>
          <div className="flex items-center gap-2">
            <input
              id={id("basis-mtime")}
              type="radio"
              name={id("basis")}
              checked={form.basis === "mtime"}
              onChange={() => set("basis", "mtime")}
            />
            <Label htmlFor={id("basis-mtime")}>Newest note's modification time</Label>
          </div>
          <div className="flex items-center gap-2">
            <input
              id={id("basis-fixed")}
              type="radio"
              name={id("basis")}
              checked={form.basis === "fixed"}
              onChange={() => set("basis", "fixed")}
            />
            <Label htmlFor={id("basis-fixed")}>Fixed text</Label>
          </div>
          {form.basis === "fixed" ? (
            <Field id={id("value")} label="Version text" error={errors.value}>
              <Input {...text("value")} placeholder="2026.1" />
            </Field>
          ) : null}
        </fieldset>
      </div>
      {errors.form ? (
        <p role="alert" className="text-sm text-destructive">
          {errors.form}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          Save wiki
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
