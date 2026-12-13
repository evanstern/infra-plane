import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { useId, useState } from "react";
import { useCsrf } from "~/components/vm-actions";
import { ApiError, type CatalogEntry, conflictCurrent, formatTime, putService } from "~/lib/api";
import {
  type BackupKind,
  entryFromForm,
  formFromEntry,
  type PlacementKind,
  type ServiceFormState,
} from "~/lib/services";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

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
  hint?: string;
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

/**
 * The service facts form (spec 046 US3): "Edit facts" with `initial` set, "Add a service" with it
 * null. Saving is a record write (PUT, operator, CSRF, audited). The write carries the version the
 * editor saw; if someone else saved first the answer is a conflict, and the form shows the stored
 * entry and keeps the edits. There is no delete.
 */
export function ServiceForm({
  initial,
  onSaved,
  onCancel,
  knownServices,
}: {
  initial: CatalogEntry | null;
  /** Catalog service names offered while writing a dependency; any name is still accepted. */
  knownServices?: readonly string[] | null;
  onSaved: (entry: CatalogEntry) => void;
  onCancel: () => void;
}) {
  const csrf = useCsrf();
  const uid = useId();
  const [form, setForm] = useState<ServiceFormState>(() => formFromEntry(initial));
  const [version, setVersion] = useState<number | null>(initial?.version ?? null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState<CatalogEntry | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = (field: string) => `${uid}-${field}`;
  const set = <K extends keyof ServiceFormState>(key: K, value: ServiceFormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    setConflict(null);
    const result = entryFromForm(form, version);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      onSaved(await putService(result.name, result.request, csrf));
    } catch (e) {
      const current = conflictCurrent(e);
      if (e instanceof ApiError && e.code === "catalog.conflict") {
        setConflict(current);
        setFailure(current ? null : e.message);
      } else {
        setFailure(e instanceof Error ? e.message : "Unexpected error");
      }
    } finally {
      setBusy(false);
    }
  }

  function loadStored(entry: CatalogEntry) {
    setForm(formFromEntry(entry));
    setVersion(entry.version);
    setConflict(null);
  }

  return (
    <form aria-label="Service facts" onSubmit={submit} className="space-y-4" noValidate>
      {conflict ? (
        <div role="alert" className="space-y-2 rounded-md border border-destructive p-3 text-sm">
          <p className="font-medium text-destructive">
            {initial
              ? "Someone else saved this service first. Your edits are still in the form."
              : `A service named ${conflict.name} already exists.`}
          </p>
          <p>
            Stored now: version {conflict.version}, saved {formatTime(conflict.updatedAt)}
            {conflict.updatedBy ? ` by ${conflict.updatedBy}` : ""}.
          </p>
          <p>
            Purpose there: <span className="italic">{conflict.purpose || "none"}</span>
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => loadStored(conflict)}>
            Load the stored version
          </Button>
        </div>
      ) : null}
      {failure ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {failure}
        </p>
      ) : null}

      <Field
        id={id("name")}
        label="Name"
        error={errors.name}
        hint="The key: lower-case letters, digits and hyphens. It cannot change later."
      >
        <Input
          id={id("name")}
          value={form.name}
          readOnly={initial !== null}
          onChange={(e) => set("name", e.target.value)}
          className="mono"
          aria-invalid={errors.name ? true : undefined}
        />
      </Field>
      <Field id={id("display")} label="Display name">
        <Input
          id={id("display")}
          value={form.displayName}
          onChange={(e) => set("displayName", e.target.value)}
        />
      </Field>
      <Field
        id={id("purpose")}
        label="Purpose"
        error={errors.purpose}
        hint="At most 500 characters."
      >
        <Textarea
          id={id("purpose")}
          value={form.purpose}
          onChange={(e) => set("purpose", e.target.value)}
          rows={3}
          aria-invalid={errors.purpose ? true : undefined}
        />
      </Field>

      <Field id={id("placement")} label="Placement" error={errors.placement}>
        <select
          id={id("placement")}
          className={selectClass}
          value={form.placementKind}
          onChange={(e) => set("placementKind", e.target.value as PlacementKind)}
        >
          <option value="none">Not placed</option>
          <option value="stack">On a stack</option>
          <option value="host">On a runtime host</option>
          <option value="vmid">On a VM</option>
        </select>
        {form.placementKind === "none" ? null : (
          <Input
            aria-label="Placement value"
            value={form.placementValue}
            onChange={(e) => set("placementValue", e.target.value)}
            placeholder={
              form.placementKind === "stack"
                ? "<host>/<stack>"
                : form.placementKind === "host"
                  ? "host name"
                  : "VM id"
            }
            className="mono"
          />
        )}
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Documents</legend>
        {form.docs.map((d, i) => (
          // The rows have no identity of their own; index keys are right for an editable list.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={`Document title ${i + 1}`}
              value={d.title}
              onChange={(e) =>
                set(
                  "docs",
                  form.docs.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)),
                )
              }
              placeholder="Title"
              className="w-48"
            />
            <Input
              aria-label={`Document reference ${i + 1}`}
              value={d.ref}
              onChange={(e) =>
                set(
                  "docs",
                  form.docs.map((x, j) => (j === i ? { ...x, ref: e.target.value } : x)),
                )
              }
              placeholder="URL or akashic:<id>"
              className="mono min-w-48 flex-1"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Remove document ${i + 1}`}
              onClick={() =>
                set(
                  "docs",
                  form.docs.filter((_, j) => j !== i),
                )
              }
            >
              Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => set("docs", [...form.docs, { title: "", ref: "" }])}
        >
          Add a document
        </Button>
        {errors.docs ? <p className="text-sm text-destructive">{errors.docs}</p> : null}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Depends on</legend>
        {form.dependsOn.map((d, i) => (
          // The rows have no identity of their own; index keys are right for an editable list.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={`Depends on service ${i + 1}`}
              value={d.service}
              list={knownServices ? id("services") : undefined}
              onChange={(e) =>
                set(
                  "dependsOn",
                  form.dependsOn.map((x, j) => (j === i ? { ...x, service: e.target.value } : x)),
                )
              }
              placeholder="Service name"
              className="mono w-48"
            />
            <Input
              aria-label={`Depends on label ${i + 1}`}
              value={d.label}
              onChange={(e) =>
                set(
                  "dependsOn",
                  form.dependsOn.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)),
                )
              }
              placeholder="reads, routes to, calls"
              className="min-w-48 flex-1"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Remove dependency ${i + 1}`}
              onClick={() =>
                set(
                  "dependsOn",
                  form.dependsOn.filter((_, j) => j !== i),
                )
              }
            >
              Remove
            </Button>
          </div>
        ))}
        {knownServices ? (
          <datalist id={id("services")}>
            {knownServices.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => set("dependsOn", [...form.dependsOn, { service: "", label: "" }])}
        >
          Add a dependency
        </Button>
        <p className="text-xs text-muted-foreground">
          A service that is not in the catalog yet is kept and shown as an unknown service.
        </p>
        {errors.dependsOn ? <p className="text-sm text-destructive">{errors.dependsOn}</p> : null}
      </fieldset>

      <Field id={id("backup")} label="Backups" error={errors.backup}>
        <select
          id={id("backup")}
          className={selectClass}
          value={form.backupKind}
          onChange={(e) => set("backupKind", e.target.value as BackupKind)}
        >
          <option value="undeclared">Not declared</option>
          <option value="subject">Backed up as a subject</option>
          <option value="none">Not needed</option>
        </select>
        {form.backupKind === "undeclared" ? null : (
          <Input
            aria-label={
              form.backupKind === "subject" ? "Backup subject" : "Reason backups are not needed"
            }
            value={form.backupValue}
            onChange={(e) => set("backupValue", e.target.value)}
            placeholder={form.backupKind === "subject" ? "vm:<id> or service:<name>" : "Why"}
            className={form.backupKind === "subject" ? "mono" : undefined}
          />
        )}
      </Field>

      <Field id={id("notes")} label="Notes" error={errors.notes} hint="At most 2000 characters.">
        <Textarea
          id={id("notes")}
          value={form.notes}
          onChange={(e) => set("notes", e.target.value)}
          rows={3}
        />
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Household status page</legend>
        <div className="flex items-center gap-2">
          <input
            id={id("household-show")}
            type="checkbox"
            checked={form.householdShow}
            onChange={(e) => set("householdShow", e.target.checked)}
          />
          <Label htmlFor={id("household-show")}>
            Show this service on the household status page
          </Label>
        </div>
        <Field
          id={id("household-name")}
          label="Name on the status page"
          error={errors.householdName}
          hint="A plain name people know it by. Empty uses the display name."
        >
          <Input
            id={id("household-name")}
            value={form.householdName}
            onChange={(e) => set("householdName", e.target.value)}
            aria-invalid={errors.householdName ? true : undefined}
          />
        </Field>
        <Field
          id={id("household-description")}
          label="Short description on the status page"
          error={errors.householdDescription}
          hint="At most 200 characters, in plain words."
        >
          <Input
            id={id("household-description")}
            value={form.householdDescription}
            onChange={(e) => set("householdDescription", e.target.value)}
            aria-invalid={errors.householdDescription ? true : undefined}
          />
        </Field>
      </fieldset>

      <div className="flex items-center gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving..." : "Save"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <span className="text-xs text-muted-foreground">Saving is a write: it is audited.</span>
      </div>
    </form>
  );
}
