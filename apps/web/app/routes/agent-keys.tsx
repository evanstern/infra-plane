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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { useCallback, useEffect, useState } from "react";
import { useRouteLoaderData } from "react-router";
import { type AgentKey, createAgentKey, listAgentKeys, revokeAgentKey } from "~/lib/api";
import type { loader as rootLoader } from "../root";
import type { Route } from "./+types/agent-keys";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Agent keys - infra-plane" }];
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Unexpected error";
}

function formatTime(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "never";
}

export default function AgentKeysPage() {
  const root = useRouteLoaderData<typeof rootLoader>("root");
  const csrf = root?.csrf ?? null;

  const [keys, setKeys] = useState<AgentKey[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<{ name: string; value: string } | null>(null);
  const [copied, setCopied] = useState(false);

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

  async function onCreate(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createAgentKey(trimmed, csrf);
      setSecret({ name: created.key.name, value: created.secret });
      setCopied(false);
      setName("");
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
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Agent keys</h1>

      {error ? (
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
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Prefix</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Last used</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {keys.map((key) => (
                  <TableRow key={key.id}>
                    <TableCell>{key.name}</TableCell>
                    <TableCell className="font-mono">{key.prefix}</TableCell>
                    <TableCell>{formatTime(key.createdAt)}</TableCell>
                    <TableCell>{formatTime(key.lastUsedAt)}</TableCell>
                    <TableCell>
                      <StatusBadge
                        family="Agent key"
                        state={key.revokedAt ? "revoked" : "active"}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      {key.revokedAt ? null : (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => onRevoke(key.id)}
                        >
                          Revoke
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
