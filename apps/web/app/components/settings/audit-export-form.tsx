// The Audit export form (spec 123): where the audit log is pushed as OpenTelemetry spans. A header
// is a name and a secret reference (the name of an environment variable, or a file path); there is
// no field for a secret value. A save carries the record version the editor saw; a conflict keeps
// the form open with the edits.
import type { AuditExportView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { useId, useState } from "react";
import { ApiError, putAuditExport } from "~/lib/api";
import {
  type AuditExportFormState,
  EMPTY_HEADER,
  fieldsFromForm,
  formFromView,
  type HeaderFormRow,
} from "~/lib/audit-export";

export const AUDIT_EXPORT_DOCS = "docs/audit-export.md";

const SELECT = "h-9 rounded-md border border-input bg-transparent px-3 text-sm";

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

export function AuditExportForm({
  view,
  csrf,
  onSaved,
  onCancel,
  onReload,
}: {
  view: AuditExportView;
  csrf: string | null;
  onSaved: () => void;
  onCancel: () => void;
  /** Called by "Reload" after a conflict, to refetch the settings. */
  onReload: () => void;
}) {
  const uid = useId();
  const id = (f: string) => `${uid}-${f}`;
  const [form, setForm] = useState<AuditExportFormState>(() => formFromView(view));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof AuditExportFormState>(key: K, value: AuditExportFormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const setHeader = (i: number, patch: Partial<HeaderFormRow>) =>
    set(
      "headers",
      form.headers.map((h, at) => (at === i ? { ...h, ...patch } : h)),
    );
  const text = (key: "endpoint" | "serviceName" | "intervalSec" | "settleSec" | "batchRows") => ({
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
    const result = fieldsFromForm(form, view);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await putAuditExport(result.fields, view.recordVersion, csrf);
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.code === "audit_export.conflict") setConflict(true);
      else setFailure(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form aria-label="Audit export" onSubmit={submit} className="space-y-4" noValidate>
      {conflict ? (
        <div role="alert" className="space-y-2 rounded-md border border-destructive p-3 text-sm">
          <p className="font-medium text-destructive">Someone changed these settings; reload</p>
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
          id={id("adapter")}
          label="Adapter"
          hint="otlp-http sends to a collector. fake keeps spans in memory (demo)."
        >
          <select
            id={id("adapter")}
            className={SELECT}
            value={form.adapter}
            onChange={(e) => set("adapter", e.target.value as AuditExportFormState["adapter"])}
          >
            <option value="otlp-http">otlp-http</option>
            <option value="fake">fake</option>
          </select>
        </Field>
        <Field
          id={id("endpoint")}
          label="Endpoint"
          error={errors.endpoint}
          hint={
            <>
              The collector's base URL; spans go to its /v1/traces. See{" "}
              <a href={AUDIT_EXPORT_DOCS} className="underline underline-offset-2">
                docs/audit-export.md
              </a>
              .
            </>
          }
        >
          <Input
            {...text("endpoint")}
            placeholder="https://collector.example.internal:4318"
            autoComplete="off"
          />
        </Field>
        <Field id={id("serviceName")} label="Service name" hint="The service.name on every span.">
          <Input {...text("serviceName")} />
        </Field>
        <Field id={id("intervalSec")} label="Push every (seconds)" error={errors.intervalSec}>
          <Input {...text("intervalSec")} inputMode="numeric" />
        </Field>
        <Field
          id={id("settleSec")}
          label="Settle window (seconds)"
          error={errors.settleSec}
          hint="A trace is sent once its newest row is this old, so a turn leaves as one trace."
        >
          <Input {...text("settleSec")} inputMode="numeric" />
        </Field>
        <Field id={id("batchRows")} label="Rows per request" error={errors.batchRows}>
          <Input {...text("batchRows")} inputMode="numeric" />
        </Field>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Headers</legend>
        <p className="text-xs text-muted-foreground">
          Each header's value comes from an environment variable or a file on the server. Name it
          here; the value is never entered, stored or shown.
        </p>
        {form.headers.map((row, i) => (
          // The rows have no stable id; they are edited in place and only appended or removed.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_8rem_1fr_8rem_auto]">
            <Field id={id(`h-name-${i}`)} label="Header name" error={errors[`header-${i}`]}>
              <Input
                id={id(`h-name-${i}`)}
                value={row.name}
                placeholder="Authorization"
                onChange={(e) => setHeader(i, { name: e.target.value })}
              />
            </Field>
            <Field id={id(`h-kind-${i}`)} label="Value from">
              <select
                id={id(`h-kind-${i}`)}
                className={SELECT}
                value={row.kind}
                onChange={(e) => setHeader(i, { kind: e.target.value as "env" | "file" })}
              >
                <option value="env">variable</option>
                <option value="file">file</option>
              </select>
            </Field>
            <Field id={id(`h-ref-${i}`)} label={row.kind === "env" ? "Variable name" : "File path"}>
              <Input
                id={id(`h-ref-${i}`)}
                value={row.reference}
                placeholder={
                  row.kind === "env" ? "AUDIT_EXPORT_TOKEN" : "/run/secrets/audit-export"
                }
                autoComplete="off"
                onChange={(e) => setHeader(i, { reference: e.target.value })}
              />
            </Field>
            <Field id={id(`h-prefix-${i}`)} label="Text before">
              <Input
                id={id(`h-prefix-${i}`)}
                value={row.prefix}
                placeholder="Bearer "
                onChange={(e) => setHeader(i, { prefix: e.target.value })}
              />
            </Field>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                set(
                  "headers",
                  form.headers.filter((_, at) => at !== i),
                )
              }
            >
              Remove header
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => set("headers", [...form.headers, { ...EMPTY_HEADER }])}
        >
          Add header
        </Button>
      </fieldset>

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <input
            id={id("enabled")}
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => set("enabled", e.target.checked)}
          />
          <Label htmlFor={id("enabled")}>Push is on</Label>
        </div>
        <div className="flex items-center gap-2">
          <input
            id={id("backfill")}
            type="checkbox"
            checked={form.backfill}
            onChange={(e) => set("backfill", e.target.checked)}
          />
          <Label htmlFor={id("backfill")}>Start from the oldest audit row</Label>
        </div>
        <p className="text-xs text-muted-foreground">
          Off, the first push starts after the newest row. The cursor is kept when you change these.
        </p>
      </div>

      {errors.form ? (
        <p role="alert" className="text-sm text-destructive">
          {errors.form}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          Save audit export
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
