// The Host access add/edit form (spec 064 D7). Key fields take the NAME of an environment
// variable, never a key: there is no secret input anywhere. A save carries the version the editor
// saw; a conflict keeps the form open with the edits.
import type { HostAccessView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { useId, useState } from "react";
import { ApiError, putHostAccess } from "~/lib/api";
import { fieldsFromForm, formFromHost, type HostAccessFormState } from "~/lib/host-access";

export const HOST_DOCS = "docs/host-hygiene.md#set-up-hosts-in-the-app";
const KEY_HELP =
  "The name of the environment variable that holds the private key. The key itself stays in your deployment config (from Vaultwarden); never paste a key here.";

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

const KeyHelp = () => (
  <>
    {KEY_HELP} See{" "}
    <a href={HOST_DOCS} className="underline underline-offset-2">
      docs/host-hygiene.md
    </a>
    .
  </>
);

export function HostAccessForm({
  initial,
  csrf,
  onSaved,
  onCancel,
  onReload,
}: {
  /** The host being edited; null adds a host. */
  initial: HostAccessView | null;
  csrf: string | null;
  onSaved: () => void;
  onCancel: () => void;
  /** Called by "Reload" after a conflict, to refetch the list. */
  onReload: () => void;
}) {
  const uid = useId();
  const id = (f: string) => `${uid}-${f}`;
  const [form, setForm] = useState<HostAccessFormState>(() => formFromHost(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof HostAccessFormState>(key: K, value: HostAccessFormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const text = (key: keyof HostAccessFormState) => ({
    id: id(key),
    value: form[key] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.target.value as never),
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
      await putHostAccess(
        initial?.entity ?? form.entity.trim(),
        result.fields,
        initial?.version ?? null,
        csrf,
      );
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.code === "host_access.conflict") {
        setConflict(true);
      } else {
        setFailure(e instanceof Error ? e.message : "Unexpected error");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form aria-label="Host access" onSubmit={submit} className="space-y-4" noValidate>
      {conflict ? (
        <div role="alert" className="space-y-2 rounded-md border border-destructive p-3 text-sm">
          <p className="font-medium text-destructive">Someone changed this host; reload</p>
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
          id={id("entity")}
          label="Entity"
          error={errors.entity}
          hint="vm:<vmid> or node:<name>"
        >
          <Input {...text("entity")} disabled={initial !== null} placeholder="vm:9005" />
        </Field>
        <div className="grid grid-cols-[1fr_6rem] gap-2">
          <Field id={id("address")} label="Address" error={errors.address}>
            <Input {...text("address")} placeholder="vm-5.example.internal" />
          </Field>
          <Field id={id("port")} label="Port" error={errors.port}>
            <Input {...text("port")} inputMode="numeric" />
          </Field>
        </div>
        <Field id={id("hygieneUser")} label="Hygiene user" error={errors.hygieneUser}>
          <Input {...text("hygieneUser")} placeholder="ip-hygiene" />
        </Field>
        <Field
          id={id("hygieneKey")}
          label="Key variable name"
          error={errors.hygieneKey}
          hint={<KeyHelp />}
        >
          <Input {...text("hygieneKey")} placeholder="IP_KEY_HYGIENE" autoComplete="off" />
        </Field>
        <div className="flex items-center gap-2 sm:col-span-2">
          <input
            id={id("sudo")}
            type="checkbox"
            checked={form.sudo}
            onChange={(e) => set("sudo", e.target.checked)}
          />
          <Label htmlFor={id("sudo")}>Hygiene account uses sudo</Label>
        </div>
        <Field id={id("patchUser")} label="Patch user (optional)" error={errors.patchUser}>
          <Input {...text("patchUser")} placeholder="ip-patch" />
        </Field>
        <Field
          id={id("patchKey")}
          label="Key variable name"
          error={errors.patchKey}
          hint={<KeyHelp />}
        >
          <Input {...text("patchKey")} placeholder="IP_KEY_PATCH" autoComplete="off" />
        </Field>
        <Field
          id={id("drillUser")}
          label="Drill user (optional)"
          error={errors.drillUser}
          hint="For restore drills of service archives: an unprivileged user that owns the drill base folder."
        >
          <Input {...text("drillUser")} placeholder="ip-drill" />
        </Field>
        <Field
          id={id("drillKey")}
          label="Key variable name"
          error={errors.drillKey}
          hint={<KeyHelp />}
        >
          <Input {...text("drillKey")} placeholder="IP_KEY_DRILL" autoComplete="off" />
        </Field>
        <Field
          id={id("runbookUser")}
          label="Runbook user (optional)"
          error={errors.runbookUser}
          hint="For host commands in a runbook: the account a command runs as. Keep it unprivileged; each command is an approved plan."
        >
          <Input {...text("runbookUser")} placeholder="ip-runbook" />
        </Field>
        <Field
          id={id("runbookKey")}
          label="Key variable name"
          error={errors.runbookKey}
          hint={<KeyHelp />}
        >
          <Input {...text("runbookKey")} placeholder="IP_KEY_RUNBOOK" autoComplete="off" />
        </Field>
      </div>
      <Field
        id={id("knownHosts")}
        label="Known hosts"
        error={errors.knownHosts}
        hint={
          initial?.knownHostsPath
            ? "One OpenSSH known_hosts line per row (public keys). Leave empty to keep using the hosts file's path."
            : "One OpenSSH known_hosts line per row (public keys)."
        }
      >
        <Textarea
          id={id("knownHosts")}
          value={form.knownHosts}
          onChange={(e) => set("knownHosts", e.target.value)}
          className="mono"
          rows={3}
          spellCheck={false}
          aria-invalid={errors.knownHosts ? true : undefined}
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          Save host
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
