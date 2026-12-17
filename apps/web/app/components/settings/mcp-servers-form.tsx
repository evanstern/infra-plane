// The MCP servers add/edit form (spec 077 D9). Headers take the NAME of an environment variable,
// never a value: there is no secret input anywhere. A save carries the version the editor saw; a
// conflict keeps the form open with the edits.
import { DELEGATION_ADAPTERS, type McpUpstreamView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { useId, useState } from "react";
import { ApiError, putMcpUpstream } from "~/lib/api";
import {
  fieldsFromUpstreamForm,
  formFromUpstream,
  type McpUpstreamFormState,
} from "~/lib/mcp-upstreams";

export const MCP_DOCS = "docs/mcp-gateway.md";
const DELEGATION_DOCS = "docs/identity/delegation-self-issued.md";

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

const POLICIES: { value: McpUpstreamFormState["policy"]; label: string }[] = [
  { value: "readOnly", label: "readOnly: trust the server's read-only marks" },
  { value: "allowList", label: "allowList: only the tools named below (default)" },
  { value: "all", label: "all: every tool (use with care)" },
];

export function McpServersForm({
  initial,
  csrf,
  onSaved,
  onCancel,
  onReload,
}: {
  /** The server being edited; null adds one. */
  initial: McpUpstreamView | null;
  csrf: string | null;
  onSaved: () => void;
  onCancel: () => void;
  /** Called by "Reload" after a conflict, to refetch the list. */
  onReload: () => void;
}) {
  const uid = useId();
  const id = (f: string) => `${uid}-${f}`;
  const [form, setForm] = useState<McpUpstreamFormState>(() => formFromUpstream(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflict, setConflict] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof McpUpstreamFormState>(key: K, value: McpUpstreamFormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const text = (key: "name" | "url" | "description" | "timeoutMs") => ({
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
    const result = fieldsFromUpstreamForm(form, initial);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await putMcpUpstream(
        initial?.name ?? form.name.trim(),
        result.fields,
        initial?.version ?? null,
        csrf,
      );
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.code === "mcp_upstream.conflict") setConflict(true);
      else setFailure(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form aria-label="MCP server" onSubmit={submit} className="space-y-4" noValidate>
      {conflict ? (
        <div role="alert" className="space-y-2 rounded-md border border-destructive p-3 text-sm">
          <p className="font-medium text-destructive">Someone changed this server; reload</p>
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
          hint="Agents connect to /mcp/gateway/<name>."
        >
          <Input {...text("name")} disabled={initial !== null} placeholder="wiki" />
        </Field>
        <Field id={id("url")} label="URL" error={errors.url}>
          <Input {...text("url")} placeholder="http://wiki.example.internal/mcp" />
        </Field>
        <Field id={id("description")} label="Description (optional)">
          <Input {...text("description")} />
        </Field>
        <Field id={id("timeoutMs")} label="Timeout (ms)" error={errors.timeoutMs}>
          <Input {...text("timeoutMs")} inputMode="numeric" />
        </Field>
        <Field id={id("policy")} label="Tool policy">
          <select
            id={id("policy")}
            className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
            value={form.policy}
            onChange={(e) => set("policy", e.target.value as McpUpstreamFormState["policy"])}
          >
            {POLICIES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id={id("allowTools")}
          label="Allowed tools"
          hint="One tool name per row. A named tool is allowed under every policy."
        >
          <Textarea
            id={id("allowTools")}
            value={form.allowTools}
            onChange={(e) => set("allowTools", e.target.value)}
            className="mono"
            rows={2}
            spellCheck={false}
          />
        </Field>
      </div>
      <Field
        id={id("headers")}
        label="Headers"
        error={errors.headers}
        hint={
          <>
            One per row: the header name, =, then the NAME of the environment variable that holds
            its value, for example Authorization = IP_MCP_WIKI_TOKEN. The value itself stays in your
            deployment config; never paste it here. See{" "}
            <a href={MCP_DOCS} className="underline underline-offset-2">
              docs/mcp-gateway.md
            </a>
            .
          </>
        }
      >
        <Textarea
          id={id("headers")}
          value={form.headers}
          onChange={(e) => set("headers", e.target.value)}
          className="mono"
          rows={2}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={errors.headers ? true : undefined}
        />
      </Field>
      <fieldset className="space-y-3 rounded-md border p-3">
        <legend className="px-1 text-sm font-medium">Delegation</legend>
        <p className="text-xs text-muted-foreground">
          Off by default: the gateway sends the Authorization header above. Choose an adapter to
          send a short-lived token for the calling operator or agent instead; the adapter must be
          turned on in the deployment config. See{" "}
          <a href={DELEGATION_DOCS} className="underline underline-offset-2">
            docs/identity/delegation-self-issued.md
          </a>
          .
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={id("delegationAdapter")} label="Delegation adapter">
            <select
              id={id("delegationAdapter")}
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              value={form.delegationAdapter}
              onChange={(e) =>
                set(
                  "delegationAdapter",
                  e.target.value as McpUpstreamFormState["delegationAdapter"],
                )
              }
            >
              <option value="">None: use the configured header</option>
              {DELEGATION_ADAPTERS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </Field>
          {form.delegationAdapter !== "" ? (
            <>
              <Field
                id={id("delegationAudience")}
                label="Delegation audience"
                error={errors.delegationAudience}
                hint="The audience (aud) the upstream expects; not a secret."
              >
                <Input
                  id={id("delegationAudience")}
                  value={form.delegationAudience}
                  onChange={(e) => set("delegationAudience", e.target.value)}
                  placeholder="https://wiki.example.internal"
                  aria-invalid={errors.delegationAudience ? true : undefined}
                />
              </Field>
              <Field id={id("delegationScopes")} label="Delegation scopes (optional)">
                <Input
                  id={id("delegationScopes")}
                  value={form.delegationScopes}
                  onChange={(e) => set("delegationScopes", e.target.value)}
                  placeholder="wiki.read"
                />
              </Field>
              <Field
                id={id("delegationTtl")}
                label="Token lifetime (seconds, optional)"
                error={errors.delegationTtl}
              >
                <Input
                  id={id("delegationTtl")}
                  value={form.delegationTtl}
                  onChange={(e) => set("delegationTtl", e.target.value)}
                  inputMode="numeric"
                  aria-invalid={errors.delegationTtl ? true : undefined}
                />
              </Field>
            </>
          ) : null}
        </div>
      </fieldset>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          Save server
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
