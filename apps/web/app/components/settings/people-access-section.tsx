// Settings → People and access (ADR-0100, spec 113 D12): who holds which role over what, the
// engine and its policy sources, the people who have signed in, and a form that asks what a
// principal may do without doing it. Owners only; the server refuses everyone else.
import {
  AUTHZ_ACTIONS,
  AUTHZ_ROLES,
  type AuthzActionView,
  type AuthzBindingInput,
  type AuthzBindingView,
  type AuthzOverview,
  type AuthzRoleView,
  type CheckAccessResult,
} from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import {
  checkAuthzAccess,
  createAuthzBinding,
  deleteAuthzBinding,
  getAuthz,
  updateAuthzBinding,
} from "~/lib/api";
import { COULD_NOT_BE_READ, peopleState } from "~/lib/settings-states";
import { DetailList, RowDialog, SettingsRow, SettingsRows } from "./settings-row";
import { useReportSettingsSection } from "./settings-shell";

type Kind = AuthzBindingInput["principal"]["kind"];

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

/** "all", or the entity keys separated by commas or spaces. */
export function parseScope(text: string): AuthzBindingInput["scope"] | null {
  const t = text.trim();
  if (t === "" || t.toLowerCase() === "all") return "all";
  const keys = t.split(/[\s,]+/).filter((k) => k !== "");
  return keys.length > 0 ? keys : null;
}

export const scopeText = (scope: AuthzBindingInput["scope"]): string =>
  scope === "all" ? "all" : scope.join(", ");

/** "Owner of all", "Operator of stack:host/name" (a long scope is counted; Edit lists it). */
function roleInWords(b: AuthzBindingView): string {
  const role = b.role.charAt(0).toUpperCase() + b.role.slice(1);
  if (b.scope === "all") return `${role} of all`;
  return b.scope.length === 1 ? `${role} of ${b.scope[0]}` : `${role} of ${b.scope.length} things`;
}

const selectClass = "h-9 rounded-md border bg-background px-2 text-sm";

function BindingForm({
  csrf,
  existing,
  onDone,
  onCancel,
}: {
  csrf: string | null;
  existing: AuthzBindingView | null;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const [kind, setKind] = useState<Kind>(existing?.principal.kind ?? "user");
  const [id, setId] = useState(existing?.principal.id ?? "");
  const [role, setRole] = useState<AuthzRoleView>(existing?.role ?? "viewer");
  const [scope, setScope] = useState(existing ? scopeText(existing.scope) : "all");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const suffix = existing ? `-${existing.id}` : "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = parseScope(scope);
    if (parsed === null || id.trim() === "") return;
    const input: AuthzBindingInput = { principal: { kind, id: id.trim() }, role, scope: parsed };
    setBusy(true);
    setError(null);
    try {
      if (existing) await updateAuthzBinding(existing.id, input, csrf);
      else await createAuthzBinding(input, csrf);
      if (!existing) setId("");
      onDone();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <div className="grid gap-1">
        <Label htmlFor={`bind-kind${suffix}`}>Grant to</Label>
        <select
          id={`bind-kind${suffix}`}
          className={selectClass}
          value={kind}
          onChange={(e) => setKind(e.target.value as Kind)}
        >
          <option value="user">Person (subject)</option>
          <option value="group">Group</option>
          <option value="agent">Agent key (id)</option>
        </select>
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`bind-id${suffix}`}>Subject, group or key id</Label>
        <Input
          id={`bind-id${suffix}`}
          value={id}
          onChange={(e) => setId(e.target.value)}
          placeholder="person-subject"
          required
        />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`bind-role${suffix}`}>Access level</Label>
        <select
          id={`bind-role${suffix}`}
          className={selectClass}
          value={role}
          onChange={(e) => setRole(e.target.value as AuthzRoleView)}
        >
          {AUTHZ_ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`bind-scope${suffix}`}>Covers</Label>
        <Input
          id={`bind-scope${suffix}`}
          value={scope}
          onChange={(e) => setScope(e.target.value)}
          placeholder="all, or vm:101, stack:host/name"
        />
        {role === "household" ? (
          <p className="text-xs text-muted-foreground">
            The household role covers the status page only; leave this as all.
          </p>
        ) : null}
      </div>
      <Button type="submit" disabled={busy || id.trim() === ""}>
        {existing ? "Save" : "Add binding"}
      </Button>
      {onCancel ? (
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      ) : null}
      {error ? (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function CheckAccessForm({ csrf }: { csrf: string | null }) {
  const [kind, setKind] = useState<Kind>("user");
  const [id, setId] = useState("");
  const [action, setAction] = useState<AuthzActionView>("change");
  const [resource, setResource] = useState("estate");
  const [destructive, setDestructive] = useState(false);
  const [result, setResult] = useState<CheckAccessResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    try {
      setResult(
        await checkAuthzAccess(
          {
            principal: { kind, id: id.trim() },
            action,
            resource: resource.trim(),
            ...(destructive ? { destructive: true } : {}),
          },
          csrf,
        ),
      );
    } catch (err) {
      setError(messageOf(err));
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2" aria-label="Check access">
      <div className="grid gap-1">
        <Label htmlFor="check-kind">Check for</Label>
        <select
          id="check-kind"
          className={selectClass}
          value={kind}
          onChange={(e) => setKind(e.target.value as Kind)}
        >
          <option value="user">Person (subject)</option>
          <option value="group">Group</option>
          <option value="agent">Agent key (id)</option>
        </select>
      </div>
      <div className="grid gap-1">
        <Label htmlFor="check-id">Principal id</Label>
        <Input id="check-id" value={id} onChange={(e) => setId(e.target.value)} required />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="check-action">Action to check</Label>
        <select
          id="check-action"
          className={selectClass}
          value={action}
          onChange={(e) => setAction(e.target.value as AuthzActionView)}
        >
          {AUTHZ_ACTIONS.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1">
        <Label htmlFor="check-resource">Resource to check</Label>
        <Input
          id="check-resource"
          value={resource}
          onChange={(e) => setResource(e.target.value)}
          placeholder="estate, vm:101, stack:host/name"
          required
        />
      </div>
      <div className="flex items-center gap-1 pb-2">
        <input
          id="check-destructive"
          type="checkbox"
          checked={destructive}
          onChange={(e) => setDestructive(e.target.checked)}
        />
        <Label htmlFor="check-destructive">Destructive</Label>
      </div>
      <Button type="submit" disabled={id.trim() === ""}>
        Check access
      </Button>
      {error ? (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {result ? (
        <p role="status" className="w-full text-sm" data-slot="check-result">
          <strong>{result.decision === "allow" ? "Allowed" : "Denied"}</strong>. {result.reason}
          {result.policyIds.length > 0 ? ` (${result.policyIds.join(", ")})` : ""}
        </p>
      ) : null}
    </form>
  );
}

export function PeopleAccessCard({
  overview,
  csrf,
  onChanged,
}: {
  overview: AuthzOverview;
  csrf: string | null;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { status } = overview;
  const keyName = (id: string) => overview.agentKeys.find((k) => k.id === id)?.name ?? id;
  const personName = (sub: string) =>
    overview.people.find((p) => p.subject === sub)?.displayName ?? sub;
  const who = (b: AuthzBindingView) =>
    b.principal.kind === "agent"
      ? `${keyName(b.principal.id)} (agent key)`
      : b.principal.kind === "group"
        ? `${b.principal.id} (group)`
        : personName(b.principal.id);

  const editingBinding = overview.bindings.find((b) => b.id === editing) ?? null;

  async function remove(b: AuthzBindingView) {
    setError(null);
    try {
      await deleteAuthzBinding(b.id, csrf);
      onChanged();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground" data-slot="authz-status">
        Engine: <strong>{status.engine}</strong>
        {status.enforcing ? "" : " (not enforcing: every signed-in operator may do everything)"}.
        {status.policySources.length > 0
          ? ` Policy files: ${status.policySources.join(", ")}.`
          : ""}
        {status.policiesValid ? "" : " The policy set does not validate."}
      </p>
      {error && editing === null ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Role bindings</h3>
        {overview.bindings.length === 0 ? (
          <p className="text-sm text-muted-foreground">No bindings yet.</p>
        ) : (
          <SettingsRows label="Role bindings">
            {overview.bindings.map((b) => (
              <SettingsRow
                key={b.id}
                name={who(b)}
                state={roleInWords(b)}
                actions={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Edit binding for ${who(b)}`}
                    onClick={() => {
                      setError(null);
                      setEditing(b.id);
                    }}
                  >
                    Edit
                  </Button>
                }
              />
            ))}
          </SettingsRows>
        )}
        <RowDialog
          open={editingBinding !== null}
          onClose={() => setEditing(null)}
          title={editingBinding ? `Edit binding for ${who(editingBinding)}` : "Edit binding"}
        >
          {editingBinding ? (
            <>
              <DetailList
                items={[
                  ["Role", editingBinding.role],
                  [
                    "Scope",
                    <span key="s" className="mono">
                      {scopeText(editingBinding.scope)}
                    </span>,
                  ],
                ]}
              />
              <BindingForm
                csrf={csrf}
                existing={editingBinding}
                onDone={() => {
                  setEditing(null);
                  onChanged();
                }}
                onCancel={() => setEditing(null)}
              />
              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Remove binding for ${who(editingBinding)}`}
                  onClick={() => remove(editingBinding)}
                >
                  Remove
                </Button>
              </div>
            </>
          ) : null}
        </RowDialog>
        <BindingForm csrf={csrf} existing={null} onDone={onChanged} />
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-medium">People who have signed in</h3>
        {overview.people.length === 0 ? (
          <p className="text-sm text-muted-foreground">No one yet.</p>
        ) : (
          <ul className="text-sm">
            {overview.people.map((p) => (
              <li key={p.subject}>
                {p.displayName}{" "}
                <span className="mono text-xs text-muted-foreground">
                  {p.subject}
                  {p.groups.length > 0 ? `, groups: ${p.groups.join(", ")}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Check access</h3>
        <CheckAccessForm csrf={csrf} />
      </div>
    </div>
  );
}

export function PeopleAccessSection({ csrf }: { csrf: string | null }) {
  const [overview, setOverview] = useState<AuthzOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setOverview(await getAuthz());
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useReportSettingsSection(overview ? peopleState(overview) : error ? COULD_NOT_BE_READ : null);
  return (
    <div data-slot="people-access">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : overview === null ? (
        <p className="text-sm text-muted-foreground">Loading...</p>
      ) : (
        <PeopleAccessCard overview={overview} csrf={csrf} onChanged={() => void load()} />
      )}
    </div>
  );
}
