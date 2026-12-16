import type { AgentRuntimeKind, RuntimeRole } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { useCallback, useEffect, useState } from "react";
import {
  DetailList,
  RowDialog,
  SettingsRow,
  SettingsRows,
} from "~/components/settings/settings-row";
import { useReportSettingsSection } from "~/components/settings/settings-shell";
import { useCsrf } from "~/components/vm-actions";
import {
  type AgentRuntime,
  type AgentRuntimeCheck,
  addAgentRuntime,
  checkAgentRuntime,
  formatTime,
  listAgentRuntimes,
  revokeAgentRuntime,
} from "~/lib/api";
import { agentRuntimesState, COULD_NOT_BE_READ } from "~/lib/settings-states";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

/** What a kind needs: Hermes calls a remote runtime, the fake runs inside the server. */
/** The roles a runtime can be added with (spec 053 D1): the role picks the key's tool set. */
const ROLES: readonly { value: RuntimeRole; label: string; hint: string }[] = [
  { value: "general", label: "General", hint: "Reads and proposes plans for tasks you start." },
  {
    value: "investigator",
    label: "Investigator",
    hint: "Investigates alerts: reads, follows runbooks, records hypotheses and proposes plans. Never applies a change.",
  },
];

const roleLabel = (role: RuntimeRole): string => ROLES.find((r) => r.value === role)?.label ?? role;

/** What an adapter can do, as short words: how events arrive, then cancel and resume. */
export const capabilityWords = (c: NonNullable<AgentRuntime["capabilities"]>): string[] => [
  c.stream ? "streams events" : "polls events",
  ...(c.cancel ? ["cancel"] : []),
  ...(c.resume ? ["resume"] : []),
];

type CheckState = { pending: true } | { pending: false; result: AgentRuntimeCheck | null };

const needsBaseUrl = (kind: AgentRuntimeKind): boolean => kind !== "fake";

/**
 * Settings > Agent runtimes (spec 052). Each runtime gets an infra-plane agent key, shown once
 * with the MCP address to register in the runtime. The runtime's own API key is never typed here:
 * the form takes the NAME of the environment variable that holds it.
 */
export function AgentRuntimesSettings() {
  const csrf = useCsrf();
  const [runtimes, setRuntimes] = useState<AgentRuntime[] | null>(null);
  const [kinds, setKinds] = useState<AgentRuntimeKind[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<AgentRuntimeKind | "">("");
  const [role, setRole] = useState<RuntimeRole>("general");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKeyEnv, setApiKeyEnv] = useState("");
  const [created, setCreated] = useState<{ name: string; secret: string; mcpUrl: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, CheckState>>({});

  const refresh = useCallback(async () => {
    try {
      const list = await listAgentRuntimes();
      setRuntimes(list.runtimes);
      setKinds(list.kinds);
      setKind((k) => k || (list.kinds[0] ?? ""));
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onAdd(event: React.FormEvent) {
    event.preventDefault();
    if (kind === "" || name.trim() === "") return;
    setBusy(true);
    setError(null);
    try {
      const added = await addAgentRuntime(
        {
          name: name.trim(),
          kind,
          role,
          ...(needsBaseUrl(kind) && baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
          ...(apiKeyEnv.trim() ? { apiKeyEnv: apiKeyEnv.trim() } : {}),
        },
        csrf,
      );
      setCreated({ name: added.runtime.name, secret: added.secret, mcpUrl: added.mcpUrl });
      setCopied(false);
      setName("");
      setBaseUrl("");
      setApiKeyEnv("");
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function onRevoke(id: string) {
    setBusy(true);
    setError(null);
    try {
      await revokeAgentRuntime(id, csrf);
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function onCheck(id: string) {
    setChecks((c) => ({ ...c, [id]: { pending: true } }));
    try {
      const result = await checkAgentRuntime(id, csrf);
      setChecks((c) => ({ ...c, [id]: { pending: false, result } }));
    } catch (e) {
      // A failed call shows as not reachable; the message never holds a secret.
      setChecks((c) => ({
        ...c,
        [id]: {
          pending: false,
          result: { ok: false, status: "Unreachable", detail: messageOf(e) },
        },
      }));
    }
  }

  async function onCopy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.secret);
      setCopied(true);
    } catch (e) {
      setError(`Copy failed: ${messageOf(e)}`);
    }
  }

  const editing = runtimes?.find((r) => r.id === editingId) ?? null;
  useReportSettingsSection(
    runtimes ? agentRuntimesState(runtimes, checks) : error ? COULD_NOT_BE_READ : null,
  );
  return (
    <div className="space-y-6">
      <p className="max-w-prose text-sm text-fg-muted">
        A runtime is an agent platform that runs tasks for you. It reaches infra-plane through the
        MCP address with its own agent key, so it can read and propose plans, and only you approve
        them.
      </p>

      {error && editing === null ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {created ? (
        <div role="status" data-slot="runtime-created" className="space-y-2 rounded-md border p-3">
          <p className="text-sm font-medium">Runtime added: {created.name}</p>
          <p className="text-sm text-fg-muted">
            Copy this agent key now. It will not be shown again. Register the MCP address and the
            key in the runtime.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">Agent key:</span>
            <code
              data-slot="agent-key-secret"
              className="flex-1 overflow-x-auto rounded-md bg-muted p-2 font-mono text-sm"
            >
              {created.secret}
            </code>
            <Button type="button" variant="outline" size="sm" onClick={() => void onCopy()}>
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className="text-sm">
            MCP address: <code className="mono [overflow-wrap:anywhere]">{created.mcpUrl}</code>
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={() => setCreated(null)}>
            Dismiss
          </Button>
        </div>
      ) : null}

      <form onSubmit={onAdd} aria-label="Add a runtime" className="grid max-w-xl gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="runtime-name">Name</Label>
          <Input
            id="runtime-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="hermes-example"
            required
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="runtime-kind">Kind</Label>
          <select
            id="runtime-kind"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            value={kind}
            onChange={(e) => setKind(e.target.value as AgentRuntimeKind)}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="runtime-role">Role</Label>
          <select
            id="runtime-role"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
            value={role}
            onChange={(e) => setRole(e.target.value as RuntimeRole)}
          >
            {ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-fg-muted">{ROLES.find((r) => r.value === role)?.hint}</p>
        </div>
        {kind !== "" && needsBaseUrl(kind) ? (
          <div className="grid gap-1.5">
            <Label htmlFor="runtime-url">Base URL</Label>
            <Input
              id="runtime-url"
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://hermes.example.internal"
              required
            />
          </div>
        ) : null}
        <div className="grid gap-1.5">
          <Label htmlFor="runtime-key-env">API key variable name</Label>
          <Input
            id="runtime-key-env"
            value={apiKeyEnv}
            onChange={(e) => setApiKeyEnv(e.target.value)}
            placeholder="HERMES_API_KEY"
            autoComplete="off"
            spellCheck={false}
            className="mono"
          />
          <p className="text-xs text-fg-muted">
            The name of the environment variable that holds the runtime's own API key. Never the key
            itself: it stays in the server's environment.
          </p>
        </div>
        <div>
          <Button type="submit" disabled={busy || kind === "" || name.trim() === ""}>
            Add runtime
          </Button>
        </div>
      </form>

      {runtimes === null ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : runtimes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No runtimes yet.</p>
      ) : (
        <SettingsRows label="Agent runtimes">
          {runtimes.map((r) => (
            <SettingsRow
              key={r.id}
              name={r.name}
              state={
                r.revokedAt ? (
                  "Revoked"
                ) : checks[r.id] ? (
                  <CheckResult state={checks[r.id]} name={r.name} />
                ) : (
                  "Not checked yet."
                )
              }
              actions={
                <>
                  {r.revokedAt ? null : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy || checks[r.id]?.pending === true}
                      aria-label={`Check ${r.name}`}
                      onClick={() => void onCheck(r.id)}
                    >
                      Check
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Edit ${r.name}`}
                    onClick={() => setEditingId(r.id)}
                  >
                    Edit
                  </Button>
                </>
              }
            />
          ))}
        </SettingsRows>
      )}
      <RowDialog
        open={editing !== null}
        onClose={() => setEditingId(null)}
        title={editing ? `Edit ${editing.name}` : "Edit runtime"}
      >
        {editing ? (
          <>
            <DetailList
              items={[
                [
                  "Kind",
                  <span key="k" className="mono">
                    {editing.kind}
                  </span>,
                ],
                [
                  "Role",
                  <span key="r" data-slot="runtime-role">
                    {roleLabel(editing.role)}
                  </span>,
                ],
                [
                  "Capabilities",
                  <span key="c" data-slot="runtime-capabilities">
                    {editing.capabilities ? capabilityWords(editing.capabilities).join(", ") : "-"}
                  </span>,
                ],
                [
                  "Base URL",
                  <span key="u" className="mono">
                    {editing.baseUrl ?? "-"}
                  </span>,
                ],
                [
                  "Key variable",
                  <span key="e" className="mono">
                    {editing.apiKeyEnv ?? "-"}
                  </span>,
                ],
                [
                  "Agent key",
                  <span key="p" className="mono">
                    {editing.keyPrefix}
                  </span>,
                ],
                ["Added", formatTime(editing.createdAt)],
                [
                  "Status",
                  <StatusBadge
                    key="s"
                    family="Agent key"
                    state={editing.revokedAt ? "revoked" : "active"}
                  />,
                ],
              ]}
            />
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            {editing.revokedAt ? null : (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  aria-label={`Revoke ${editing.name}`}
                  onClick={async () => {
                    await onRevoke(editing.id);
                    setEditingId(null);
                  }}
                >
                  Revoke
                </Button>
              </div>
            )}
          </>
        ) : null}
      </RowDialog>
    </div>
  );
}

function CheckResult({ state, name }: { state: CheckState | undefined; name: string }) {
  if (!state) return null;
  if (state.pending) {
    return (
      <span role="status" className="text-xs text-fg-muted">
        Checking...
      </span>
    );
  }
  const r = state.result;
  if (!r) return null;
  return (
    <span
      role="status"
      data-slot="runtime-check"
      aria-label={`Check result for ${name}`}
      className={`text-xs ${r.ok ? "text-fg-muted" : "text-destructive"}`}
    >
      {r.ok ? r.status : `${r.status}: ${r.detail}`}
    </span>
  );
}
