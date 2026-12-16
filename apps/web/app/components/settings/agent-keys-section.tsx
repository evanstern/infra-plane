import { AUTHZ_TIERS, type AuthzTierView } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@infra-plane/ui/components/ui/card";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { useCallback, useEffect, useState } from "react";
import { useRouteLoaderData } from "react-router";
import {
  type AgentKey,
  createAgentKey,
  listAgentKeys,
  revokeAgentKey,
  setAgentKeyTier,
} from "~/lib/api";
import { parseKeyUpstreams } from "~/lib/mcp-upstreams";
import { agentKeysState, COULD_NOT_BE_READ } from "~/lib/settings-states";
import type { loader as rootLoader } from "../../root";
import { DetailList, RowDialog, SettingsRow, SettingsRows } from "./settings-row";
import { useReportSettingsSection } from "./settings-shell";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Unexpected error";
}

function formatTime(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "never";
}

/** "Tier read-only, last used 2h 5m ago" / "Revoked" (spec 164 D3). */
export function keyRowState(key: AgentKey, nowMs: number): string {
  if (key.revokedAt) return "Revoked";
  return `Tier ${key.tier}, ${key.lastUsedAt ? `last used ${formatAgo(key.lastUsedAt, nowMs)}` : "never used"}`;
}

/** Agent keys, a section of Settings under Access (spec 163 D7): the page it used to be, without its title. */
export function AgentKeysSection() {
  const root = useRouteLoaderData<typeof rootLoader>("root");
  const csrf = root?.csrf ?? null;

  const [keys, setKeys] = useState<AgentKey[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [upstreamsText, setUpstreamsText] = useState("");
  const [extText, setExtText] = useState("");
  const [prReposText, setPrReposText] = useState("");
  const [tier, setTier] = useState<AuthzTierView>("read-only");
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<{ name: string; value: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = keys?.find((k) => k.id === editingId) ?? null;

  const refresh = useCallback(async () => {
    try {
      setKeys(await listAgentKeys());
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useReportSettingsSection(keys ? agentKeysState(keys) : error ? COULD_NOT_BE_READ : null);

  async function onCreate(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const parsed = parseKeyUpstreams(upstreamsText);
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    const ext = parseKeyUpstreams(extText);
    if (ext.error) {
      setError(ext.error);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await createAgentKey(
        trimmed,
        csrf,
        parsed.upstreams,
        ext.upstreams.map((u) => `ext:${u}`),
        prReposText
          .split(/[\s,]+/)
          .map((r) => r.trim())
          .filter((r) => r !== ""),
        tier,
      );
      setSecret({ name: created.key.name, value: created.secret });
      setCopied(false);
      setName("");
      setUpstreamsText("");
      setExtText("");
      setPrReposText("");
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
      await revokeAgentKey(id, csrf);
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function onTier(id: string, next: AuthzTierView) {
    setBusy(true);
    setError(null);
    try {
      await setAgentKeyTier(id, next, csrf);
      await refresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function onCopy() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret.value);
      setCopied(true);
    } catch (e) {
      setError(`Copy failed: ${messageOf(e)}`);
    }
  }

  return (
    <div className="space-y-6">
      {error && editing === null ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {secret ? (
        <Card role="status">
          <CardHeader>
            <CardTitle>Key created: {secret.name}</CardTitle>
            <CardDescription>Copy this key now. It will not be shown again.</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded-md bg-muted p-2 font-mono text-sm">
              {secret.value}
            </code>
            <Button type="button" variant="outline" onClick={onCopy}>
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setSecret(null)}>
              Dismiss
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Create a key</CardTitle>
          <CardDescription>Agents use a key to call the infra-plane API.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onCreate} className="flex items-end gap-2">
            <div className="grid flex-1 gap-2">
              <Label htmlFor="key-name">Name</Label>
              <Input
                id="key-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ci-agent"
                required
              />
            </div>
            <div className="grid flex-1 gap-2">
              <Label htmlFor="key-upstreams">MCP servers (optional)</Label>
              <Input
                id="key-upstreams"
                value={upstreamsText}
                onChange={(e) => setUpstreamsText(e.target.value)}
                placeholder="wiki, notes (or * for all)"
                aria-describedby="key-upstreams-hint"
              />
              <p id="key-upstreams-hint" className="text-xs text-muted-foreground">
                The gateway servers this key may reach, by name. Empty means none.
              </p>
            </div>
            <div className="grid flex-1 gap-2">
              <Label htmlFor="key-ext">Pass-through tools (optional)</Label>
              <Input
                id="key-ext"
                value={extText}
                onChange={(e) => setExtText(e.target.value)}
                placeholder="demo (or * for all)"
                aria-describedby="key-ext-hint"
              />
              <p id="key-ext-hint" className="text-xs text-muted-foreground">
                Servers whose offered tools this key sees on /mcp as
                ext_&lt;server&gt;_&lt;tool&gt;. It must also list the server above. Empty means
                none.
              </p>
            </div>
            <div className="grid flex-1 gap-2">
              <Label htmlFor="key-pr-repos">Pull request repositories (optional)</Label>
              <Input
                id="key-pr-repos"
                value={prReposText}
                onChange={(e) => setPrReposText(e.target.value)}
                placeholder="owner/name, owner/other"
                aria-describedby="key-pr-repos-hint"
              />
              <p id="key-pr-repos-hint" className="text-xs text-muted-foreground">
                Narrows the deployment's list of repositories this key may open draft fix pull
                requests against. Empty means the whole list.
              </p>
            </div>
            <div className="grid flex-1 gap-2">
              <Label htmlFor="key-tier">Tier</Label>
              <select
                id="key-tier"
                value={tier}
                onChange={(e) => setTier(e.target.value as AuthzTierView)}
                className="h-9 rounded-md border bg-background px-2 text-sm"
                aria-describedby="key-tier-hint"
              >
                {AUTHZ_TIERS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <p id="key-tier-hint" className="text-xs text-muted-foreground">
                The most this key's agent may do: read-only reads, reversible also plans and applies
                reversible changes, destructive adds destructive plans. Default read-only.
              </p>
            </div>
            <Button type="submit" disabled={busy || name.trim() === ""}>
              Create key
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Keys</CardTitle>
        </CardHeader>
        <CardContent>
          {keys === null ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : keys.length === 0 ? (
            <p className="text-sm text-muted-foreground">No agent keys yet.</p>
          ) : (
            <SettingsRows label="Agent keys">
              {keys.map((key) => (
                <SettingsRow
                  key={key.id}
                  name={key.name}
                  state={keyRowState(key, Date.now())}
                  actions={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Edit ${key.name}`}
                      onClick={() => setEditingId(key.id)}
                    >
                      Edit
                    </Button>
                  }
                />
              ))}
            </SettingsRows>
          )}
        </CardContent>
      </Card>
      <RowDialog
        open={editing !== null}
        onClose={() => setEditingId(null)}
        title={editing ? `Edit ${editing.name}` : "Edit key"}
      >
        {editing ? (
          <>
            <DetailList
              items={[
                [
                  "Prefix",
                  <span key="p" className="font-mono">
                    {editing.prefix}
                  </span>,
                ],
                ["Created", formatTime(editing.createdAt)],
                [
                  "MCP servers",
                  <span key="u" className="mono">
                    {editing.upstreams.length > 0 ? editing.upstreams.join(", ") : "none"}
                  </span>,
                ],
                [
                  "Pull request repos",
                  <span key="r" className="mono">
                    {editing.prRepos.length > 0 ? editing.prRepos.join(", ") : "all allowed"}
                  </span>,
                ],
                ["Last used", formatTime(editing.lastUsedAt)],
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
            {editing.revokedAt ? (
              <p className="text-sm">Tier: {editing.tier}</p>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <Label htmlFor={`tier-${editing.id}`}>Tier</Label>
                <select
                  id={`tier-${editing.id}`}
                  aria-label={`Tier of ${editing.name}`}
                  value={editing.tier}
                  disabled={busy}
                  onChange={(e) => onTier(editing.id, e.target.value as AuthzTierView)}
                  className="h-8 rounded-md border bg-background px-2 text-sm"
                >
                  {AUTHZ_TIERS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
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
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </>
        ) : null}
      </RowDialog>
    </div>
  );
}
