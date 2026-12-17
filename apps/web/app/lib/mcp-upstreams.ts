// MCP servers form helpers (spec 077 D9): the edit form's state, its checks (the contract's own
// schema, so the browser and the API agree) and the conversion to the fields a PUT sends. A header
// is only ever a NAME and an environment variable's NAME: nothing in this file has a place for a
// header value.
import {
  DEFAULT_TOOL_POLICY,
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  GATEWAY_ALL_UPSTREAMS,
  MCP_UPSTREAM_NAME_PATTERN,
  type McpUpstreamFields,
  type McpUpstreamView,
  mcpUpstreamFieldsSchema,
  type ToolPolicy,
  type UpstreamDelegation,
  type UpstreamHeader,
} from "@infra-plane/contracts";

export interface McpUpstreamFormState {
  name: string;
  url: string;
  description: string;
  policy: ToolPolicy;
  /** One tool name per row. */
  allowTools: string;
  /** One `Header-Name = ENV_VAR_NAME` per row. */
  headers: string;
  timeoutMs: string;
  /** The delegation adapter, or "" for the upstream's own credential (spec 180). */
  delegationAdapter: "" | UpstreamDelegation["adapter"];
  delegationAudience: string;
  /** Scopes split on spaces or commas. */
  delegationScopes: string;
  delegationTtl: string;
}

export const EMPTY_UPSTREAM_FORM: McpUpstreamFormState = {
  name: "",
  url: "",
  description: "",
  policy: DEFAULT_TOOL_POLICY,
  allowTools: "",
  headers: "",
  timeoutMs: String(DEFAULT_UPSTREAM_TIMEOUT_MS),
  delegationAdapter: "",
  delegationAudience: "",
  delegationScopes: "",
  delegationTtl: "",
};

export const formFromUpstream = (u: McpUpstreamView | null): McpUpstreamFormState =>
  u === null
    ? { ...EMPTY_UPSTREAM_FORM }
    : {
        name: u.name,
        url: u.url ?? "",
        description: u.description,
        policy: u.policy,
        allowTools: u.allowTools.join("\n"),
        headers: u.headers.map((h) => `${h.name} = ${h.valueRef.name}`).join("\n"),
        timeoutMs: String(u.timeoutMs),
        delegationAdapter: u.delegation?.adapter ?? "",
        delegationAudience: u.delegation?.audience ?? "",
        delegationScopes: (u.delegation?.scopes ?? []).join(" "),
        delegationTtl:
          u.delegation?.ttlSeconds === undefined ? "" : String(u.delegation.ttlSeconds),
      };

const lines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");

/** Parses `Name = ENV_NAME` rows; a row without `=` is an error naming its number. */
export function parseHeaderRows(text: string): { headers: UpstreamHeader[]; error: string | null } {
  const headers: UpstreamHeader[] = [];
  const rows = lines(text);
  for (const [i, row] of rows.entries()) {
    const at = row.indexOf("=");
    if (at < 1) {
      return {
        headers: [],
        error: `Row ${i + 1}: write the header name, then =, then the NAME of the environment variable.`,
      };
    }
    headers.push({
      name: row.slice(0, at).trim(),
      valueRef: { kind: "env", name: row.slice(at + 1).trim() },
    });
  }
  return { headers, error: null };
}

export type UpstreamFormResult =
  | { ok: true; fields: McpUpstreamFields }
  | { ok: false; errors: Record<string, string> };

const fieldOf = (path: readonly PropertyKey[]): string => {
  const a = String(path[0] ?? "form");
  if (a === "delegation") return path[1] === "ttlSeconds" ? "delegationTtl" : "delegationAudience";
  return a === "headers" ? "headers" : a;
};

/**
 * Builds the fields a save sends, or the errors to show. The PUT replaces the app's record, so the
 * result starts from the record's current overrides and sets only what the editor changed from the
 * effective values: a field the file supplies stays the file's until the editor changes it. A new
 * server (`upstream` null) sends everything that is not a default.
 */
export function fieldsFromUpstreamForm(
  form: McpUpstreamFormState,
  upstream: McpUpstreamView | null,
): UpstreamFormResult {
  const errors: Record<string, string> = {};
  const name = form.name.trim();
  if (upstream === null && !MCP_UPSTREAM_NAME_PATTERN.test(name)) {
    errors.name = "Use a lower-case name: a-z, 0-9 and -, up to 40 characters.";
  }
  const url = form.url.trim();
  if (url === "") errors.url = "A URL is required.";
  const timeout = Number(
    form.timeoutMs.trim() === "" ? DEFAULT_UPSTREAM_TIMEOUT_MS : form.timeoutMs,
  );
  if (!Number.isInteger(timeout))
    errors.timeoutMs = "The timeout is a whole number of milliseconds.";
  const parsedHeaders = parseHeaderRows(form.headers);
  if (parsedHeaders.error) errors.headers = parsedHeaders.error;
  let delegation: UpstreamDelegation | null = null;
  if (form.delegationAdapter !== "") {
    const audience = form.delegationAudience.trim();
    const ttlText = form.delegationTtl.trim();
    const ttl = ttlText === "" ? undefined : Number(ttlText);
    const scopes = form.delegationScopes.split(/[\s,]+/).filter((t) => t !== "");
    if (audience === "")
      errors.delegationAudience = "The audience the upstream expects is required.";
    if (ttl !== undefined && !Number.isInteger(ttl))
      errors.delegationTtl = "The lifetime is a whole number of seconds.";
    delegation = {
      adapter: form.delegationAdapter,
      audience,
      ...(scopes.length > 0 ? { scopes } : {}),
      ...(ttl !== undefined && Number.isInteger(ttl) ? { ttlSeconds: ttl } : {}),
    };
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const base: McpUpstreamFields = upstream?.overrides ?? {};
  const next: McpUpstreamFields = { ...base };
  const changed = <T>(now: T, was: T | undefined, key: keyof McpUpstreamFields): boolean =>
    upstream === null
      ? true
      : base[key] !== undefined || JSON.stringify(now) !== JSON.stringify(was);
  const set = <K extends keyof McpUpstreamFields>(
    key: K,
    value: McpUpstreamFields[K],
    was: McpUpstreamFields[K] | undefined,
    isDefault: boolean,
  ) => {
    if (changed(value, was, key) && !(upstream === null && isDefault)) next[key] = value;
  };
  set("url", url, upstream?.url ?? undefined, false);
  set(
    "description",
    form.description.trim(),
    upstream?.description,
    form.description.trim() === "",
  );
  set("policy", form.policy, upstream?.policy, form.policy === DEFAULT_TOOL_POLICY);
  set(
    "allowTools",
    lines(form.allowTools),
    upstream?.allowTools,
    lines(form.allowTools).length === 0,
  );
  set(
    "headers",
    parsedHeaders.headers,
    upstream?.headers.map((h) => ({ name: h.name, valueRef: h.valueRef })),
    parsedHeaders.headers.length === 0,
  );
  set("timeoutMs", timeout, upstream?.timeoutMs, timeout === DEFAULT_UPSTREAM_TIMEOUT_MS);
  if (delegation !== null) {
    set("delegation", delegation, upstream?.delegation ?? undefined, false);
  } else if (upstream?.delegation) {
    // The editor chose "none": drop the app's record of it (a file-supplied one stays the file's).
    delete next.delegation;
  }

  const parsed = mcpUpstreamFieldsSchema.safeParse(next);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const f = fieldOf(issue.path);
      if (errors[f] === undefined) errors[f] = issue.message;
    }
    return { ok: false, errors };
  }
  return { ok: true, fields: parsed.data };
}

/** What a reset drops, in words, from the fields the app record sets. */
export function upstreamOverrideNames(o: McpUpstreamFields): string[] {
  const names: string[] = [];
  if (o.url !== undefined) names.push("the URL");
  if (o.description !== undefined) names.push("the description");
  if (o.policy !== undefined) names.push("the tool policy");
  if (o.allowTools !== undefined) names.push("the allowed tools");
  if (o.headers !== undefined) names.push("the headers");
  if (o.timeoutMs !== undefined) names.push("the timeout");
  if (o.delegation !== undefined) names.push("the delegation");
  if (o.offered !== undefined) names.push("the offered tools");
  if (o.limits !== undefined) names.push("the limits");
  if (o.enabled === false) names.push("the disabled setting");
  return names;
}

/** The status word a view carries: its kind, and for a missing header the variable name. */
export function parseUpstreamStatus(status: string): {
  kind: "ok" | "disabled" | "header-missing";
  name: string | null;
} {
  if (status.startsWith("header-missing:")) {
    return { kind: "header-missing", name: status.slice("header-missing:".length) };
  }
  return { kind: status === "disabled" ? "disabled" : "ok", name: null };
}

/** The upstreams of a key form: names or `*`, split on commas, spaces and newlines. */
export function parseKeyUpstreams(text: string): { upstreams: string[]; error: string | null } {
  const upstreams = [...new Set(text.split(/[\s,]+/).filter((t) => t !== ""))];
  const bad = upstreams.find(
    (u) => u !== GATEWAY_ALL_UPSTREAMS && !MCP_UPSTREAM_NAME_PATTERN.test(u),
  );
  return {
    upstreams,
    error: bad === undefined ? null : `"${bad}" is not a server name (a-z, 0-9, -) or *.`,
  };
}
