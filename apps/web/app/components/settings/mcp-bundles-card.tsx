// Settings → MCP servers → Tool bundles (spec 178 D1): named sets of gateway tools, each served as
// its own MCP endpoint at /mcp/gateway/bundle/<name>. Edited beside the MCP servers, layered the
// same way (the config file's entry, overridden per field by the app). Limits are shown read-only
// with the bucket's current fill; they are set in the config file.
import type { LimitStatus, McpBundleList, McpBundleView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { useCallback, useEffect, useId, useState } from "react";
import { ApiError, getMcpBundles, putMcpBundle, resetMcpBundle, toggleMcpBundle } from "~/lib/api";
import { DetailList, RowDialog, SettingsRow, SettingsRows } from "./settings-row";

/** "30 calls a minute per caller (burst 5), 12 left now" for the read-only status. */
export function limitWords(l: LimitStatus): string[] {
  const out: string[] = [];
  if (l.perCaller) {
    out.push(
      `${l.perCaller.rate} calls a minute per caller, burst ${l.perCaller.burst}${
        l.perCaller.source === "default" ? " (default)" : ""
      }`,
    );
  }
  if (l.perUpstream) {
    out.push(
      `${l.perUpstream.rate} calls a minute in all, burst ${l.perUpstream.burst}, ${Math.floor(
        l.perUpstream.available,
      )} left now${l.perUpstream.source === "default" ? " (default)" : ""}`,
    );
  }
  return out;
}

/** The limits as a read-only line, shared with the MCP server's detail list. */
export function LimitsStatus({ limits }: { limits: LimitStatus }) {
  const words = limitWords(limits);
  return (
    <span data-testid="limit-status">{words.length === 0 ? "no limit" : words.join("; ")}</span>
  );
}

const toolsOf = (text: string): string[] =>
  text
    .split(/[\n,]/)
    .map((t) => t.trim())
    .filter((t) => t !== "");

function BundleForm({
  initial,
  csrf,
  onSaved,
  onCancel,
  onReload,
}: {
  initial: McpBundleView | null;
  csrf: string | null;
  onSaved: () => void;
  onCancel: () => void;
  onReload: () => void;
}) {
  const uid = useId();
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [tools, setTools] = useState((initial?.tools ?? []).join("\n"));
  const [searchOnly, setSearchOnly] = useState(initial?.searchOnly ?? false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setConflict(false);
    const slug = (initial?.name ?? name).trim();
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(slug)) {
      setError("The name must be a lower-case slug of 1 to 40 characters (a-z, 0-9, -).");
      return;
    }
    const list = toolsOf(tools);
    if (list.length === 0) {
      setError("List at least one tool, for example ext.demo.echo or ext.demo.*.");
      return;
    }
    setBusy(true);
    try {
      await putMcpBundle(
        slug,
        { description: description.trim(), tools: list, searchOnly },
        initial?.version ?? null,
        csrf,
      );
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.code === "mcp_bundle.conflict") setConflict(true);
      else setError(e instanceof Error ? e.message : "Unexpected error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form aria-label="Tool bundle" onSubmit={submit} className="space-y-4" noValidate>
      {conflict ? (
        <div role="alert" className="space-y-2 rounded-md border border-destructive p-3 text-sm">
          <p className="font-medium text-destructive">Someone changed this bundle; reload</p>
          <p>Your edits are still in the form.</p>
          <Button type="button" variant="outline" size="sm" onClick={onReload}>
            Reload
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-name`}>Bundle name</Label>
        <Input
          id={`${uid}-name`}
          value={name}
          disabled={initial !== null}
          placeholder="triage"
          onChange={(e) => setName(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          Agents connect to /mcp/gateway/bundle/&lt;name&gt;.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-description`}>Description (optional)</Label>
        <Input
          id={`${uid}-description`}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-tools`}>Tools</Label>
        <Textarea
          id={`${uid}-tools`}
          value={tools}
          onChange={(e) => setTools(e.target.value)}
          className="mono"
          rows={4}
          spellCheck={false}
        />
        <p className="text-xs text-muted-foreground">
          One per row: ext.&lt;server&gt;.&lt;tool&gt;, and a row may end in * to take every tool
          with that prefix. Agents see each tool as &lt;server&gt;__&lt;tool&gt;.
        </p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={searchOnly}
          onChange={(e) => setSearchOnly(e.target.checked)}
        />
        Search only: the list shows just the search tool (needs tool search turned on)
      </label>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          Save bundle
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

const rowText = (b: McpBundleView): string => {
  const n = `${b.tools.length} ${b.tools.length === 1 ? "tool entry" : "tool entries"}`;
  if (!b.enabled) return `Disabled. ${n}.`;
  if (b.unknownUpstreams.length > 0) {
    return `Names a server that is not set up: ${b.unknownUpstreams.join(", ")}. ${n}.`;
  }
  return `${n}${b.searchOnly ? ", search only" : ""}.`;
};

export function McpBundlesCard({
  list,
  csrf,
  onChanged,
}: {
  list: McpBundleList;
  csrf: string | null;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<{ bundle: McpBundleView | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const current = editing?.bundle
    ? (list.bundles.find((b) => b.name === editing.bundle?.name) ?? editing.bundle)
    : null;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setFailure(null);
    try {
      await action();
      onChanged();
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="mcp-bundles">
      <h3 className="text-sm font-semibold">Tool bundles</h3>
      <p className="text-sm text-muted-foreground">
        A bundle is a small, named set of tools from the servers above, served as its own MCP
        endpoint. Give an agent a bundle's address instead of every server's full list.
        {list.searchEnabled ? " Tool search is on." : " Tool search is off."}
      </p>
      {failure && current === null ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      {list.bundles.length > 0 ? (
        <SettingsRows label="Tool bundles">
          {list.bundles.map((b) => (
            <SettingsRow
              key={b.name}
              ariaLabel={`bundle ${b.name}`}
              testId={`bundle-row-${b.name}`}
              name={b.name}
              mono
              state={rowText(b)}
              mark={b.unknownUpstreams.length > 0 ? "fail" : null}
              actions={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => setEditing({ bundle: b })}
                >
                  Edit
                </Button>
              }
            />
          ))}
        </SettingsRows>
      ) : (
        <p className="text-sm text-muted-foreground">No bundle is set up yet.</p>
      )}
      {editing === null ? (
        <Button type="button" onClick={() => setEditing({ bundle: null })}>
          Add bundle
        </Button>
      ) : editing.bundle === null ? (
        <BundleForm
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
        open={current !== null}
        onClose={() => setEditing(null)}
        title={current ? `Edit bundle ${current.name}` : "Edit bundle"}
        wide
      >
        {current ? (
          <>
            <DetailList
              items={[
                [
                  "Endpoint",
                  <span key="p" className="mono">
                    {current.path}
                  </span>,
                ],
                [
                  "Source",
                  current.origin === "file"
                    ? current.version === null
                      ? "from config"
                      : "from config (edited)"
                    : "app",
                ],
                ["Limits", <LimitsStatus key="l" limits={current.limits} />],
              ]}
            />
            {failure ? (
              <p role="alert" className="text-sm text-destructive">
                {failure}
              </p>
            ) : null}
            <BundleForm
              key={current.name}
              initial={current}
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
            <div className="flex flex-wrap gap-2 border-t pt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  const b = current;
                  setEditing(null);
                  void run(() =>
                    toggleMcpBundle(b.name, b.enabled ? "disable" : "enable", b.version, csrf),
                  );
                }}
              >
                {current.enabled ? "Disable" : "Enable"}
              </Button>
              {current.version !== null ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    const b = current;
                    setEditing(null);
                    void run(() => resetMcpBundle(b.name, b.version, csrf));
                  }}
                >
                  {current.origin === "app" ? "Remove" : "Reset to file values"}
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </RowDialog>
    </div>
  );
}

/** Loads the bundles and shows them; a failed load is said, quietly, beside the servers. */
export function McpBundlesSection({ csrf }: { csrf: string | null }) {
  const [list, setList] = useState<McpBundleList | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    getMcpBundles().then(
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
      <p className="text-sm text-muted-foreground">Tool bundles could not be loaded.</p>
    ) : null;
  }
  return <McpBundlesCard list={list} csrf={csrf} onChanged={load} />;
}
