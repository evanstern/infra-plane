// Settings → MCP servers (spec 077 D9): the servers behind the auth gateway. One row per server with
// its source (the config file or the app), status, tool policy, tool count and last check, and the
// actions that edit the app's record. Check runs `initialize` and `tools/list` and shows each tool
// with its annotations and whether the policy allows it. Headers appear as variable NAMES with a
// "set" or "missing" mark, never a value.
import type {
  ExtOffered,
  ExtToolState,
  McpUpstreamCheckResult,
  McpUpstreamList,
  McpUpstreamView,
} from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Dialog, DialogContent } from "@infra-plane/ui/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatTime } from "@infra-plane/ui/lib/format";
import { useCallback, useEffect, useState } from "react";
import {
  checkMcpUpstream,
  disableMcpUpstream,
  enableMcpUpstream,
  getMcpUpstreams,
  putMcpUpstream,
  resetMcpUpstream,
} from "~/lib/api";
import { parseUpstreamStatus, upstreamOverrideNames } from "~/lib/mcp-upstreams";
import { MCP_DOCS, McpServersForm } from "./mcp-servers-form";

const SourceMark = ({ source }: { source: "file" | "app" | null }) =>
  source === null ? null : (
    <span className="ml-1 inline-block rounded border px-1 text-xs whitespace-nowrap text-muted-foreground">
      {source === "file" ? "from config" : "app"}
    </span>
  );

function UpstreamStatus({ status }: { status: string }) {
  const { kind, name } = parseUpstreamStatus(status);
  switch (kind) {
    case "header-missing":
      return <StatusBadge family="Check" state="down" detail={`header missing: ${name}`} />;
    case "disabled":
      return <StatusBadge family="Coverage" state="not-applicable" detail="disabled" />;
    default:
      return <StatusBadge family="Check" state="up" aria-label="ok" />;
  }
}

/** The policy as a mark; `all` carries a warning so it is never missed. */
function PolicyMark({ policy }: { policy: McpUpstreamView["policy"] }) {
  if (policy === "all") {
    return (
      <span
        data-testid="policy-all-warning"
        className="inline-block rounded border-2 px-1.5 text-xs font-bold whitespace-nowrap"
      >
        all tools (warning)
      </span>
    );
  }
  return (
    <span className="inline-block rounded border px-1.5 text-xs whitespace-nowrap">{policy}</span>
  );
}

const CHECK_WORDS: Record<McpUpstreamCheckResult["result"], string> = {
  ok: "ok",
  disabled: "disabled",
  "header-missing": "a header variable is not set",
  unreachable: "unreachable",
  timeout: "timed out",
  error: "error",
};

const OFFER_STATE_WORDS: Record<ExtToolState, string> = {
  offered: "offered",
  "not-allowed": "not allowed by the policy",
  missing: "missing upstream",
  "schema-invalid": "input schema not usable",
  disabled: "server disabled",
  unreachable: "server unreachable",
};

function CheckPanel({
  result,
  offered,
  onAllow,
  onOffer,
  disabled,
}: {
  result: McpUpstreamCheckResult;
  /** What the operator offers now, so a toggle writes the whole list. */
  offered: readonly ExtOffered[];
  /** Adds the tool to the server's allowed tools. */
  onAllow: (tool: string) => void;
  /** Writes the offered list (spec 078 D8). */
  onOffer: (next: ExtOffered[]) => void;
  disabled: boolean;
}) {
  return (
    <div role="status" className="mt-2 space-y-2 rounded-md border p-3 text-sm">
      <p>
        <strong>Check {result.name}:</strong> {CHECK_WORDS[result.result]}
        {result.detail ? ` (${result.detail})` : ""}, {formatTime(result.at)}
      </p>
      {result.tools.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tool</TableHead>
              <TableHead>Read-only (the server's own mark, a hint only)</TableHead>
              <TableHead>Policy</TableHead>
              <TableHead>
                <span className="sr-only">Allow</span>
              </TableHead>
              <TableHead>Offer to the assistant</TableHead>
              <TableHead>Effect</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.tools.map((t) => (
              <TableRow key={t.name} data-testid={`tool-${t.name}`}>
                <TableCell className="mono">{t.name}</TableCell>
                <TableCell>
                  {t.readOnlyHint === null
                    ? "not stated"
                    : t.readOnlyHint
                      ? "read-only"
                      : "not read-only"}
                </TableCell>
                <TableCell>
                  <StatusBadge
                    family="Check"
                    state={t.allowed ? "up" : "down"}
                    detail={t.allowed ? `allowed (${t.reason})` : `blocked (${t.reason})`}
                  />
                </TableCell>
                <TableCell>
                  {t.allowed ? null : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={disabled}
                      onClick={() => onAllow(t.name)}
                    >
                      Allow {t.name}
                    </Button>
                  )}
                </TableCell>
                <TableCell>
                  {t.allowed ? (
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        aria-label={`Offer ${t.name} to the assistant`}
                        checked={offered.some((o) => o.tool === t.name)}
                        disabled={disabled}
                        onChange={(e) =>
                          onOffer(
                            e.target.checked
                              ? [...offered, { tool: t.name, effect: "change" }]
                              : offered.filter((o) => o.tool !== t.name),
                          )
                        }
                      />
                      {t.offer ? OFFER_STATE_WORDS[t.offer.state] : "off"}
                    </label>
                  ) : (
                    <span className="text-xs text-muted-foreground">allow the tool first</span>
                  )}
                </TableCell>
                <TableCell>
                  {offered.some((o) => o.tool === t.name) ? (
                    <div className="space-y-1">
                      <select
                        aria-label={`Effect of ${t.name}`}
                        className="rounded border bg-background px-1 py-0.5 text-sm"
                        value={offered.find((o) => o.tool === t.name)?.effect ?? "change"}
                        disabled={disabled}
                        onChange={(e) =>
                          onOffer(
                            offered.map((o) =>
                              o.tool === t.name
                                ? { tool: t.name, effect: e.target.value as ExtOffered["effect"] }
                                : o,
                            ),
                          )
                        }
                      >
                        <option value="change">change (plan and approve)</option>
                        <option value="read">read (no approval)</option>
                      </select>
                      {offered.find((o) => o.tool === t.name)?.effect === "read" ? (
                        <p
                          className="max-w-56 text-xs font-medium"
                          data-testid={`read-warning-${t.name}`}
                        >
                          A read tool runs without approval. The server's own read-only mark is not
                          believed; you are vouching for it.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
      {result.missingOffered.length > 0 ? (
        <p data-testid="missing-upstream" className="text-sm">
          Missing upstream, no longer offered: {result.missingOffered.join(", ")}.
        </p>
      ) : null}
    </div>
  );
}

type Editing = { upstream: McpUpstreamView | null } | null;

export function McpServersCard({
  list,
  csrf,
  onChanged,
}: {
  list: McpUpstreamList;
  csrf: string | null;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const [resetting, setResetting] = useState<McpUpstreamView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, McpUpstreamCheckResult | string>>({});
  const [failure, setFailure] = useState<string | null>(null);

  async function run(name: string, action: () => Promise<unknown>) {
    setBusy(name);
    setFailure(null);
    try {
      await action();
      onChanged();
    } catch (e) {
      setFailure(`${name}: ${e instanceof Error ? e.message : "error"}`);
    } finally {
      setBusy(null);
    }
  }

  async function check(name: string) {
    setBusy(name);
    try {
      const r = await checkMcpUpstream(name, csrf);
      setResults((all) => ({ ...all, [name]: r }));
      onChanged();
    } catch (e) {
      setResults((all) => ({ ...all, [name]: e instanceof Error ? e.message : "error" }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card data-testid="mcp-servers">
      <CardHeader>
        <CardTitle>
          <h2>MCP servers</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Internal MCP servers that agents reach only through infra-plane, at
          /mcp/gateway/&lt;name&gt;, with an agent key that lists the server. Every call is audited.
          A header value is named by the environment variable that holds it; the value itself is
          never stored here. See {MCP_DOCS}.
        </p>
        {list.note ? (
          <p role="note" className="text-sm">
            {list.note}
          </p>
        ) : null}
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : null}
        {list.upstreams.length > 0 ? (
          <div className="relative overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>URL</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Tool policy</TableHead>
                  <TableHead>Tools</TableHead>
                  <TableHead>Last check</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.upstreams.map((u) => {
                  const result = results[u.name];
                  return (
                    <TableRow key={u.name} data-testid={`mcp-row-${u.name}`}>
                      <TableCell className="mono font-medium whitespace-normal">
                        {u.name}
                        {u.origin === "file" ? (
                          <SourceMark source="file" />
                        ) : (
                          <SourceMark source="app" />
                        )}
                        {u.origin === "file" && u.version !== null ? (
                          <span className="ml-1 text-xs text-muted-foreground">(edited)</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="mono whitespace-normal">
                        {u.url ?? "-"}
                        {u.headers.length > 0 ? (
                          <ul className="mt-1 text-xs text-muted-foreground">
                            {u.headers.map((h) => (
                              <li key={h.name}>
                                {h.name} {"->"} {h.valueRef.name}{" "}
                                <span
                                  data-testid={`header-${h.valueRef.name}`}
                                  className={h.status === "missing" ? "text-fg-danger" : ""}
                                >
                                  {h.status}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <UpstreamStatus status={u.status} />
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        <PolicyMark policy={u.policy} />
                        {u.allowTools.length > 0 ? (
                          <span className="mono ml-1 text-xs">+ {u.allowTools.join(", ")}</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {u.toolCount ?? "-"}
                        {u.offered.length > 0 ? (
                          <ul data-testid={`offered-${u.name}`} className="mono mt-1 text-xs">
                            {u.offered.map((o) => (
                              <li key={o.tool}>
                                ext.{u.name}.{o.tool} ({o.effect})
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </TableCell>
                      <TableCell className="whitespace-normal text-sm">
                        {u.lastCheck
                          ? `${CHECK_WORDS[u.lastCheck.result]}, ${formatTime(u.lastCheck.at)}`
                          : "never"}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy !== null}
                            onClick={() => void check(u.name)}
                          >
                            Check
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy !== null}
                            onClick={() => setEditing({ upstream: u })}
                          >
                            Edit
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy !== null}
                            onClick={() =>
                              void run(u.name, () =>
                                u.enabled
                                  ? disableMcpUpstream(u.name, u.version, csrf)
                                  : enableMcpUpstream(u.name, u.version, csrf),
                              )
                            }
                          >
                            {u.enabled ? "Disable" : "Enable"}
                          </Button>
                          {u.version !== null ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busy !== null}
                              onClick={() => setResetting(u)}
                            >
                              Reset
                            </Button>
                          ) : null}
                        </div>
                        {result !== undefined ? (
                          typeof result === "string" ? (
                            <p role="status" className="mt-1 text-xs">
                              Check failed: {result}
                            </p>
                          ) : (
                            <CheckPanel
                              result={result}
                              offered={u.offered}
                              disabled={busy !== null}
                              onOffer={(next) =>
                                void run(u.name, () =>
                                  putMcpUpstream(
                                    u.name,
                                    { ...u.overrides, offered: next },
                                    u.version,
                                    csrf,
                                  ),
                                )
                              }
                              onAllow={(tool) =>
                                void run(u.name, async () => {
                                  await putMcpUpstream(
                                    u.name,
                                    { ...u.overrides, allowTools: [...u.allowTools, tool] },
                                    u.version,
                                    csrf,
                                  );
                                  setResults((all) => {
                                    const { [u.name]: _gone, ...rest } = all;
                                    return rest;
                                  });
                                })
                              }
                            />
                          )
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No MCP server is set up yet.</p>
        )}

        {editing === null ? (
          <Button type="button" onClick={() => setEditing({ upstream: null })}>
            Add server
          </Button>
        ) : (
          <McpServersForm
            key={editing.upstream?.name ?? "new"}
            initial={editing.upstream}
            csrf={csrf}
            onSaved={() => {
              setEditing(null);
              onChanged();
            }}
            onCancel={() => setEditing(null)}
            onReload={() => {
              setEditing(null);
              onChanged();
            }}
          />
        )}

        <Dialog
          open={resetting !== null}
          onOpenChange={(o) => (o ? undefined : setResetting(null))}
        >
          <DialogContent
            title="Reset MCP server"
            description="Drop the app's settings for this server"
            className="top-[20vh] max-w-md"
          >
            {resetting ? (
              <div className="grid gap-4 p-4">
                <h2 className="text-lg font-semibold">
                  {resetting.origin === "app" ? "Remove" : "Reset"} {resetting.name}?
                </h2>
                <p className="text-sm">
                  {resetting.origin === "app"
                    ? `${resetting.name} exists only in the app, so it is removed: agents can no longer reach it.`
                    : `${resetting.name} goes back to its values in the config file. The app drops ${
                        upstreamOverrideNames(resetting.overrides).join(", ") || "its settings"
                      }.`}
                </p>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setResetting(null)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => {
                      const u = resetting;
                      setResetting(null);
                      void run(u.name, () => resetMcpUpstream(u.name, u.version, csrf));
                    }}
                  >
                    {resetting.origin === "app" ? "Remove server" : "Reset to file values"}
                  </Button>
                </div>
              </div>
            ) : null}
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

/** Loads the list and shows it; a failed load is said, not hidden. */
export function McpServersSection({ csrf }: { csrf: string | null }) {
  const [list, setList] = useState<McpUpstreamList | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    getMcpUpstreams().then(
      (l) => {
        setList(l);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, []);
  useEffect(load, [load]);
  if (list === null) {
    return failed ? (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>MCP servers</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">MCP servers could not be loaded.</p>
        </CardContent>
      </Card>
    ) : null;
  }
  return <McpServersCard list={list} csrf={csrf} onChanged={load} />;
}
