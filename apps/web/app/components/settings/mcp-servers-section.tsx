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
  McpUpstreamProtocolEra,
  McpUpstreamView,
} from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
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
import { COULD_NOT_BE_READ, mcpServersState } from "~/lib/settings-states";
import { GatewayCallersCard } from "./gateway-callers-card";
import { LimitsStatus, McpBundlesSection } from "./mcp-bundles-card";
import { MCP_DOCS, McpServersForm } from "./mcp-servers-form";
import { DetailList, RowDialog, SettingsRow, SettingsRows } from "./settings-row";
import { useReportSettingsSection } from "./settings-shell";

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

/** The protocol era the last `server/discover` probe found (spec 175 D9). */
const ERA_WORDS: Record<McpUpstreamProtocolEra["era"], string> = {
  "2026": "MCP 2026-07-28 (stateless)",
  "2025": "MCP 2025 (initialize and sessions)",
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

/** The row's sentence and mark (spec 164 D3): status in words, then "6 of 9 tools offered". */
export function upstreamRow(
  u: McpUpstreamView,
  result: McpUpstreamCheckResult | string | undefined,
): { text: string; mark: "pass" | "fail" | null } {
  const { kind, name } = parseUpstreamStatus(u.status);
  const tools = u.toolCount === null ? "" : ` ${u.offered.length} of ${u.toolCount} tools offered.`;
  if (kind === "header-missing") return { text: `Header missing: ${name}.${tools}`, mark: "fail" };
  if (kind === "disabled") return { text: `Disabled.${tools}`, mark: null };
  if (typeof result === "string") return { text: `Check failed: ${result}.${tools}`, mark: "fail" };
  const last = result ?? u.lastCheck;
  if (!last) return { text: `Not checked yet.${tools}`, mark: null };
  if (last.result === "ok") return { text: `Reached.${tools}`, mark: "pass" };
  return { text: `Fails: ${CHECK_WORDS[last.result]}.${tools}`, mark: "fail" };
}

/** What Edit holds besides the form: the moved fields, the Check result with its tools, Disable and Reset. */
function UpstreamEdit({
  u,
  result,
  busy,
  failure,
  onOffer,
  onAllow,
  onToggle,
  onReset,
  form,
}: {
  u: McpUpstreamView;
  result: McpUpstreamCheckResult | string | undefined;
  busy: boolean;
  failure: string | null;
  onOffer: (next: ExtOffered[]) => void;
  onAllow: (tool: string) => void;
  onToggle: () => void;
  onReset: () => void;
  form: React.ReactNode;
}) {
  return (
    <>
      <DetailList
        items={[
          [
            "Source",
            <span key="s">
              <SourceMark source={u.origin === "file" ? "file" : "app"} />
              {u.origin === "file" && u.version !== null ? (
                <span className="ml-1 text-xs text-muted-foreground">(edited)</span>
              ) : null}
            </span>,
          ],
          [
            "URL",
            <span key="u" className="mono">
              {u.url ?? "-"}
            </span>,
          ],
          [
            "Headers",
            u.headers.length > 0 ? (
              <ul key="h" className="text-xs text-muted-foreground">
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
            ) : (
              "none"
            ),
          ],
          [
            "Delegation",
            <span key="dg" data-testid={`delegation-${u.name}`}>
              {u.delegation
                ? `${u.delegation.adapter}, audience ${u.delegation.audience}${
                    u.delegation.scopes?.length ? `, scopes ${u.delegation.scopes.join(" ")}` : ""
                  }`
                : "none: sends the configured header"}
            </span>,
          ],
          ["Status", <UpstreamStatus key="st" status={u.status} />],
          [
            "Tool policy",
            <span key="p">
              <PolicyMark policy={u.policy} />
              {u.allowTools.length > 0 ? (
                <span className="mono ml-1 text-xs">+ {u.allowTools.join(", ")}</span>
              ) : null}
            </span>,
          ],
          [
            "Tools",
            <span key="t">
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
            </span>,
          ],
          ["Limits", <LimitsStatus key="lim" limits={u.limits} />],
          [
            "Last check",
            u.lastCheck
              ? `${CHECK_WORDS[u.lastCheck.result]}, ${formatTime(u.lastCheck.at)}`
              : "never",
          ],
          [
            "Protocol",
            <span key="pe" data-testid={`protocol-${u.name}`}>
              {u.protocolEra
                ? `${ERA_WORDS[u.protocolEra.era]}, probed ${formatTime(u.protocolEra.checkedAt)}`
                : "not probed yet"}
            </span>,
          ],
        ]}
      />
      {result !== undefined ? (
        typeof result === "string" ? (
          <p role="status" className="text-xs">
            Check failed: {result}
          </p>
        ) : (
          <CheckPanel
            result={result}
            offered={u.offered}
            disabled={busy}
            onOffer={onOffer}
            onAllow={onAllow}
          />
        )
      ) : (
        <p className="text-xs text-muted-foreground">
          Run Check on the row to list this server's tools here.
        </p>
      )}
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      {form}
      <div className="flex flex-wrap gap-2 border-t pt-3">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onToggle}>
          {u.enabled ? "Disable" : "Enable"}
        </Button>
        {u.version !== null ? (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onReset}>
            Reset
          </Button>
        ) : null}
      </div>
    </>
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
  const editingUpstream = editing?.upstream
    ? (list.upstreams.find((x) => x.name === editing.upstream?.name) ?? editing.upstream)
    : null;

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
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Internal MCP servers that agents reach only through infra-plane, at
        /mcp/gateway/&lt;name&gt;, with an agent key that lists the server. Every call is audited. A
        header value is named by the environment variable that holds it; the value itself is never
        stored here. See {MCP_DOCS}.
      </p>
      {list.note ? (
        <p role="note" className="text-sm">
          {list.note}
        </p>
      ) : null}
      {failure && editingUpstream === null ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      {list.upstreams.length > 0 ? (
        <SettingsRows label="MCP servers">
          {list.upstreams.map((u) => {
            const r = results[u.name];
            const { text, mark } = upstreamRow(u, r);
            return (
              <SettingsRow
                key={u.name}
                ariaLabel={u.name}
                testId={`mcp-row-${u.name}`}
                name={u.name}
                mono
                state={text}
                mark={mark}
                actions={
                  <>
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
                  </>
                }
              />
            );
          })}
        </SettingsRows>
      ) : (
        <p className="text-sm text-muted-foreground">No MCP server is set up yet.</p>
      )}

      {editing === null ? (
        <Button type="button" onClick={() => setEditing({ upstream: null })}>
          Add server
        </Button>
      ) : editing.upstream === null ? (
        <McpServersForm
          key="new"
          initial={null}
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
      ) : null}

      <RowDialog
        open={editingUpstream !== null}
        onClose={() => setEditing(null)}
        title={editingUpstream ? `Edit ${editingUpstream.name}` : "Edit server"}
        wide
      >
        {editingUpstream ? (
          <UpstreamEdit
            u={editingUpstream}
            result={results[editingUpstream.name]}
            busy={busy !== null}
            failure={failure}
            onOffer={(next) =>
              void run(editingUpstream.name, () =>
                putMcpUpstream(
                  editingUpstream.name,
                  { ...editingUpstream.overrides, offered: next },
                  editingUpstream.version,
                  csrf,
                ),
              )
            }
            onAllow={(tool) =>
              void run(editingUpstream.name, async () => {
                await putMcpUpstream(
                  editingUpstream.name,
                  {
                    ...editingUpstream.overrides,
                    allowTools: [...editingUpstream.allowTools, tool],
                  },
                  editingUpstream.version,
                  csrf,
                );
                setResults((all) => {
                  const { [editingUpstream.name]: _gone, ...rest } = all;
                  return rest;
                });
              })
            }
            onToggle={() => {
              const u = editingUpstream;
              setEditing(null);
              void run(u.name, () =>
                u.enabled
                  ? disableMcpUpstream(u.name, u.version, csrf)
                  : enableMcpUpstream(u.name, u.version, csrf),
              );
            }}
            onReset={() => {
              const u = editingUpstream;
              setEditing(null);
              setResetting(u);
            }}
            form={
              <McpServersForm
                key={editingUpstream.name}
                initial={editingUpstream}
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
            }
          />
        ) : null}
      </RowDialog>

      <Dialog open={resetting !== null} onOpenChange={(o) => (o ? undefined : setResetting(null))}>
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
    </div>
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
  useReportSettingsSection(list ? mcpServersState(list) : failed ? COULD_NOT_BE_READ : null);
  if (list === null) {
    return failed ? (
      <div>
        <p className="text-sm text-muted-foreground">MCP servers could not be loaded.</p>
      </div>
    ) : null;
  }
  return (
    <div className="space-y-8">
      <McpServersCard list={list} csrf={csrf} onChanged={load} />
      <GatewayCallersCard />
      <McpBundlesSection csrf={csrf} />
    </div>
  );
}
