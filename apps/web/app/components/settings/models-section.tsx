// Settings > Models (spec 122 D2, D3, D4): which provider and model each role uses, the providers
// with a Test button, the local-only switch, and the report of integrations that send data off the
// local network. Keys appear by NAME only. A setting from the app says so, and "Use the file's
// choice" drops it.
import { MODEL_ROLES, type ModelRoleName } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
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
import { formatTime } from "~/lib/api";
import {
  getModels,
  judgeSummary,
  judgeWarning,
  type ModelJudgeCheckView,
  type ModelList,
  type ModelProviderView,
  type ModelRoleView,
  messageOfError,
  type ProviderForm,
  putModelLocalOnly,
  putModelProvider,
  putModelRole,
  removeModelProvider,
  runJudgeCheck,
  testModelProvider,
  toolCallingText,
} from "~/lib/models";

const ROLE_HELP: Record<ModelRoleName, string> = {
  answer: "Writes the cited answers.",
  judge: "Checks each citation against its source.",
  tools: "Chooses tools in the assistant's tool phase.",
  draft: "Drafts for captures, incidents, logs, reports and update summaries.",
};

const SourceMark = ({ source }: { source: "file" | "app" | null }) =>
  source === null ? null : (
    <span className="ml-1 inline-block rounded border px-1 text-xs whitespace-nowrap text-muted-foreground">
      {source}
    </span>
  );

/** The judge check: the last result, its warning below the bar, and a button to run it. */
export function JudgeCheckPanel({
  check,
  minAgreement,
  csrf,
  onRan,
}: {
  check: ModelJudgeCheckView | null;
  minAgreement: number;
  csrf: string | null;
  onRan: (c: ModelJudgeCheckView) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const warning = judgeWarning(check);
  return (
    <div data-slot="judge-check" className="space-y-2">
      <h3 className="text-base font-semibold">Judge check</h3>
      <p className="text-sm text-muted-foreground">
        Runs the judge model over {check?.total ?? 20} built-in claim and excerpt pairs with known
        verdicts and shows how often it agrees. Below {Math.round(minAgreement * 100)}% the app
        warns and still uses it.
      </p>
      {check ? (
        <p className="text-sm" data-slot="judge-check-result">
          {judgeSummary(check)}, {formatTime(check.at)}.{" "}
          {check.stale ? (
            <span data-slot="judge-check-stale">
              Stale: the judge model changed since this result.
            </span>
          ) : null}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">The judge has not been checked yet.</p>
      )}
      {warning ? (
        <p role="alert" className="text-sm font-medium text-destructive" data-slot="judge-warning">
          {warning}
        </p>
      ) : null}
      {failure ? (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setFailure(null);
          runJudgeCheck(csrf).then(
            (c) => {
              setBusy(false);
              onRan(c);
            },
            (e) => {
              setBusy(false);
              setFailure(messageOfError(e));
            },
          );
        }}
      >
        {busy ? "Running judge check" : "Run judge check"}
      </Button>
    </div>
  );
}

function ProviderForm_({
  initial,
  csrf,
  onSaved,
  onCancel,
}: {
  initial: ModelProviderView | null;
  csrf: string | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [url, setUrl] = useState(initial?.url ?? "");
  const [keyKind, setKeyKind] = useState<"none" | "env" | "file">(initial?.key?.kind ?? "none");
  const [keyName, setKeyName] = useState(initial?.key?.name ?? "");
  const [tools, setTools] = useState<"auto" | "on" | "off">(initial?.toolCalling ?? "auto");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function save() {
    const fields: ProviderForm = {
      url: url.trim(),
      toolCalling: tools,
      ...(initial?.adapter === "fake" ? { adapter: "fake" as const } : {}),
      ...(keyKind === "env" && keyName.trim() ? { keyEnv: keyName.trim() } : {}),
      ...(keyKind === "file" && keyName.trim() ? { keyFile: keyName.trim() } : {}),
    };
    setBusy(true);
    setError(null);
    putModelProvider(name.trim(), fields, initial?.version ?? null, csrf).then(
      () => {
        setBusy(false);
        onSaved();
      },
      (e) => {
        setBusy(false);
        setError(messageOfError(e));
      },
    );
  }

  return (
    <form
      data-slot="provider-form"
      className="grid max-w-xl gap-3 rounded border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h3 className="text-base font-semibold">
        {initial ? `Edit ${initial.name}` : "Add provider"}
      </h3>
      <div className="grid gap-1">
        <Label htmlFor="model-provider-name">Name</Label>
        <Input
          id="model-provider-name"
          value={name}
          disabled={initial !== null}
          onChange={(e) => setName(e.target.value)}
          placeholder="local-ollama"
        />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="model-provider-url">API base URL</Label>
        <Input
          id="model-provider-url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="http://127.0.0.1:11434/v1"
        />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="model-provider-key-kind">API key</Label>
        <div className="flex flex-wrap items-center gap-2">
          <select
            id="model-provider-key-kind"
            className="h-9 rounded border bg-bg px-2 text-sm"
            value={keyKind}
            onChange={(e) => setKeyKind(e.target.value as "none" | "env" | "file")}
          >
            <option value="none">No key</option>
            <option value="env">Environment variable</option>
            <option value="file">File path</option>
          </select>
          {keyKind !== "none" ? (
            <Input
              aria-label={keyKind === "env" ? "Variable name" : "File path"}
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              className="max-w-xs"
              placeholder={keyKind === "env" ? "IP_MODEL_KEY" : "/run/secrets/model_key"}
            />
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          The key is named here, never pasted. It is read from the variable or file when a call is
          made.
        </p>
      </div>
      <div className="grid gap-1">
        <Label htmlFor="model-provider-tools">Tool calling</Label>
        <select
          id="model-provider-tools"
          className="h-9 max-w-xs rounded border bg-bg px-2 text-sm"
          value={tools}
          onChange={(e) => setTools(e.target.value as "auto" | "on" | "off")}
        >
          <option value="auto">Auto (probe the model)</option>
          <option value="on">On</option>
          <option value="off">Off</option>
        </select>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || name.trim() === "" || url.trim() === ""}>
          Save provider
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function RoleRow({
  role,
  list,
  csrf,
  onChanged,
}: {
  role: ModelRoleView;
  list: ModelList;
  csrf: string | null;
  onChanged: () => void;
}) {
  const [provider, setProvider] = useState(role.provider ?? list.providers[0]?.name ?? "");
  const [model, setModel] = useState(role.model ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A change from outside (a reload) replaces what the row shows.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the stored choice resets the row
  useEffect(() => {
    setProvider(role.provider ?? list.providers[0]?.name ?? "");
    setModel(role.model ?? "");
  }, [role.provider, role.model]);

  const dirty = provider !== (role.provider ?? "") || model !== (role.model ?? "");
  function save(value: { provider: string; model: string } | null) {
    setBusy(true);
    setError(null);
    putModelRole(role.role, value, csrf).then(
      () => {
        setBusy(false);
        onChanged();
      },
      (e) => {
        setBusy(false);
        setError(messageOfError(e));
      },
    );
  }

  const warning = role.role === "judge" ? judgeWarning(list.judge.check) : null;
  return (
    <TableRow data-slot="model-role" data-role={role.role}>
      <TableCell className="whitespace-normal">
        <span className="font-medium">{role.role}</span>
        <br />
        <span className="text-xs text-muted-foreground">{ROLE_HELP[role.role]}</span>
      </TableCell>
      <TableCell>
        <select
          aria-label={`${role.role} provider`}
          className="h-9 rounded border bg-bg px-2 text-sm"
          value={provider}
          onChange={(e) => setProvider(e.target.value)}
        >
          {list.providers.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
      </TableCell>
      <TableCell>
        <Input
          aria-label={`${role.role} model`}
          value={model}
          onChange={(e) => setModel(e.target.value)}
          className="mono min-w-40"
        />
        {role.fallback ? (
          <p className="mt-1 text-xs text-muted-foreground">Not set: uses the answer role.</p>
        ) : (
          <SourceMark source={role.source} />
        )}
      </TableCell>
      <TableCell className="whitespace-normal text-sm" data-slot="role-tools">
        {toolCallingText(role)}
        {role.probe?.detail ? (
          <span className="block text-xs text-muted-foreground">{role.probe.detail}</span>
        ) : null}
      </TableCell>
      <TableCell className="whitespace-normal text-sm" data-slot="role-judge">
        {role.role === "judge" ? (
          warning ? (
            <span className="font-medium text-destructive">{warning}</span>
          ) : list.judge.check ? (
            `${Math.round(list.judge.check.agreement * 100)}% agreement${list.judge.check.stale ? " (stale)" : ""}`
          ) : (
            "Not checked yet"
          )
        ) : (
          "-"
        )}
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || !dirty || provider === "" || model.trim() === ""}
            onClick={() => save({ provider, model: model.trim() })}
          >
            Save role
          </Button>
          {role.source === "app" ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => save(null)}
            >
              {role.fileValue ? "Use the file's choice" : "Clear"}
            </Button>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="mt-1 text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </TableCell>
    </TableRow>
  );
}

export function ModelsCard({
  list,
  csrf,
  onChanged,
}: {
  list: ModelList;
  csrf: string | null;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<{ provider: ModelProviderView | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, string>>({});
  const [localError, setLocalError] = useState<string | null>(null);

  function run(name: string, action: () => Promise<unknown>) {
    setBusy(name);
    setFailure(null);
    action().then(
      () => {
        setBusy(null);
        onChanged();
      },
      (e) => {
        setBusy(null);
        setFailure(`${name}: ${messageOfError(e)}`);
      },
    );
  }

  function test(p: ModelProviderView) {
    setBusy(p.name);
    testModelProvider(p.name, null, csrf).then(
      (r) => {
        setBusy(null);
        setResults((all) => ({
          ...all,
          [p.name]: r.ok
            ? `Answered, ${formatTime(r.at)}`
            : `Test failed: ${r.detail ?? "no answer"}`,
        }));
        onChanged();
      },
      (e) => {
        setBusy(null);
        setResults((all) => ({ ...all, [p.name]: `Test failed: ${messageOfError(e)}` }));
      },
    );
  }

  return (
    <Card data-testid="models">
      <CardHeader>
        <CardTitle>
          <h2>Models</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <p className="text-sm text-muted-foreground">
          Which model does each job. Settings made here sit over{" "}
          {list.fromFile ? "the model file" : "the configured model"} and apply at once. A key is
          named by variable or file, never stored here.
        </p>
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : null}

        <section className="space-y-2" aria-label="Providers">
          <h3 className="text-base font-semibold">Providers</h3>
          {list.providers.length === 0 ? (
            <p className="text-sm text-muted-foreground">No provider is set up yet.</p>
          ) : (
            <div className="relative overflow-x-auto">
              <Table aria-label="Model providers">
                <TableHeader>
                  <TableRow>
                    <TableHead>Provider</TableHead>
                    <TableHead>Address</TableHead>
                    <TableHead>Key</TableHead>
                    <TableHead>Tool calling</TableHead>
                    <TableHead>Where</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.providers.map((p) => (
                    <TableRow key={p.name} data-slot="model-provider" data-provider={p.name}>
                      <TableCell className="whitespace-normal">
                        <span className="mono font-medium">{p.name}</span>
                        <SourceMark source={p.source} />
                        {p.overridden ? (
                          <span className="ml-1 text-xs text-muted-foreground">
                            overrides the file
                          </span>
                        ) : null}
                        <br />
                        <span className="text-xs text-muted-foreground">{p.adapter}</span>
                      </TableCell>
                      <TableCell className="mono whitespace-normal text-xs">{p.url}</TableCell>
                      <TableCell className="whitespace-normal text-xs">
                        {p.key ? (
                          <>
                            <span className="mono">{p.key.name}</span>
                            {p.keyAvailable === false ? (
                              <span className="block text-destructive">
                                key not available: {p.key.name}
                              </span>
                            ) : null}
                          </>
                        ) : (
                          "no key"
                        )}
                      </TableCell>
                      <TableCell className="text-sm">{p.toolCalling}</TableCell>
                      <TableCell className="whitespace-normal text-sm" data-slot="provider-where">
                        {p.local ? "On the local network" : "Off the local network"}
                        <span className="block text-xs text-muted-foreground">{p.addressNote}</span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy !== null}
                            onClick={() => test(p)}
                          >
                            Test
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy !== null}
                            onClick={() => setEditing({ provider: p })}
                          >
                            Edit
                          </Button>
                          {p.version !== null ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy !== null}
                              onClick={() =>
                                run(p.name, () => removeModelProvider(p.name, p.version, csrf))
                              }
                            >
                              {p.overridden ? "Use the file's entry" : "Remove"}
                            </Button>
                          ) : null}
                        </div>
                        {(results[p.name] ?? p.lastTest) ? (
                          <p role="status" className="mt-1 text-xs">
                            {results[p.name] ??
                              (p.lastTest?.ok
                                ? `Answered, ${formatTime(p.lastTest.at)}`
                                : `Test failed: ${p.lastTest?.detail ?? "no answer"}`)}
                          </p>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {editing === null ? (
            <Button type="button" onClick={() => setEditing({ provider: null })}>
              Add provider
            </Button>
          ) : (
            <ProviderForm_
              key={editing.provider?.name ?? "new"}
              initial={editing.provider}
              csrf={csrf}
              onSaved={() => {
                setEditing(null);
                onChanged();
              }}
              onCancel={() => setEditing(null)}
            />
          )}
        </section>

        <section className="space-y-2" aria-label="Roles">
          <h3 className="text-base font-semibold">Roles</h3>
          <div className="relative overflow-x-auto">
            <Table aria-label="Model roles">
              <TableHeader>
                <TableRow>
                  <TableHead>Role</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Tool calling</TableHead>
                  <TableHead>Judge check</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {MODEL_ROLES.map((r) => {
                  const role = list.roles.find((x) => x.role === r);
                  return role ? (
                    <RoleRow key={r} role={role} list={list} csrf={csrf} onChanged={onChanged} />
                  ) : null;
                })}
              </TableBody>
            </Table>
          </div>
        </section>

        <section className="space-y-2" aria-label="Local only">
          <h3 className="text-base font-semibold">Local only</h3>
          <div className="flex items-center gap-2">
            <input
              id="models-local-only"
              type="checkbox"
              checked={list.localOnly.value}
              disabled={busy !== null}
              onChange={(e) => {
                setLocalError(null);
                putModelLocalOnly(e.target.checked, csrf).then(onChanged, (err) =>
                  setLocalError(messageOfError(err)),
                );
              }}
            />
            <Label htmlFor="models-local-only">Local only</Label>
            <SourceMark source={list.localOnly.source === "app" ? "app" : "file"} />
          </div>
          <p className="text-sm text-muted-foreground">
            With this on, every model provider must be on a private address (this machine, a private
            network, or a tailnet), and a call to anything else is refused. It covers model calls
            only; the list below shows the rest.
          </p>
          {localError ? (
            <p role="alert" className="text-sm text-destructive" data-slot="local-only-error">
              {localError}
            </p>
          ) : null}
        </section>

        <section className="space-y-2" aria-label="Sends data off the local network">
          <h3 className="text-base font-semibold">Sends data off the local network</h3>
          {list.offLan.length === 0 ? (
            <p className="text-sm" data-slot="off-lan-empty">
              No configured integration sends data off the local network.
            </p>
          ) : (
            <Table aria-label="Integrations that send data off the local network">
              <TableHeader>
                <TableRow>
                  <TableHead>Integration</TableHead>
                  <TableHead>Endpoint</TableHead>
                  <TableHead>What it sends</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.offLan.map((i) => (
                  <TableRow key={`${i.name}-${i.endpoint}`} data-slot="off-lan-item">
                    <TableCell className="whitespace-normal font-medium">{i.name}</TableCell>
                    <TableCell className="mono whitespace-normal text-xs">
                      {i.endpoint}
                      <span className="block text-muted-foreground">{i.note}</span>
                    </TableCell>
                    <TableCell className="whitespace-normal text-sm">{i.sends}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <p className="text-xs text-muted-foreground">
            Informational only: nothing here is blocked.
          </p>
        </section>
      </CardContent>
    </Card>
  );
}

/** Loads the models and shows them; a failed load is said, not hidden. Absent models show nothing. */
export function ModelsSection({ csrf }: { csrf: string | null }) {
  const [list, setList] = useState<ModelList | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    getModels().then(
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
            <h2>Models</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            No model is configured. Set IP_LLM_FILE or the IP_LLM_* variables to choose one.
          </p>
        </CardContent>
      </Card>
    ) : null;
  }
  return <ModelsCard list={list} csrf={csrf} onChanged={load} />;
}
