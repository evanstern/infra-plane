// The upstream registry (ADR-0070, ADR-0043, spec 077 D3): the MCP servers behind the gateway. It
// layers the app's `mcp-upstream` records over the baseline file (a file entry can be overridden
// per field or disabled, never deleted), tracks the source of every field, and writes records with
// compare-and-set. The store has no delete, so a reset writes a tombstone.
//
// A header value is only ever NAMED: `buildTarget` (client.ts) reads it at the moment of a call.
// No view, error or audit entry built here holds one.
import {
  type Actor,
  DEFAULT_TOOL_POLICY,
  DEFAULT_UPSTREAM_TIMEOUT_MS,
  DEFAULT_UPSTREAM_TRANSPORT,
  type GatewayLimits,
  type LimitStatus,
  MCP_UPSTREAM_NAME_PATTERN,
  type McpUpstreamCheckResult,
  type McpUpstreamFields,
  type McpUpstreamFileEntry,
  type McpUpstreamList,
  type McpUpstreamSources,
  type McpUpstreamView,
  mcpUpstreamFieldsSchema,
  type UpstreamDelegation,
} from "@infra-plane/contracts";
import {
  adapterFor,
  buildTarget,
  type EffectiveUpstream,
  listAllTools,
  type UpstreamEnvReader,
} from "./client.js";
import { probeUpstreamEra, type UpstreamEraInfo } from "./era.js";
import { GatewayError } from "./errors.js";
import { extStateOf } from "./ext.js";
import { toolDecision, type UpstreamTool } from "./policy.js";
import {
  isMcpUpstreamError,
  type JsonRpcMessage,
  type McpUpstreamPort,
  type McpUpstreamTarget,
} from "./ports/mcp-upstream.js";
import { type GatewayStoredRecord, type GatewayStorePort, isStoreError } from "./ports/store.js";
import { actorKeyOf } from "./util/actor-key.js";

/** The stored form of an app override. `removed` marks a reset (the store cannot delete). */
export interface McpUpstreamRecord extends GatewayStoredRecord {
  readonly name: string;
  readonly fields: McpUpstreamFields;
  readonly removed: boolean;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

export interface GatewayUpstreamService {
  /** `fake` is the demo's in-process upstream; `http` is Streamable HTTP. */
  readonly mode: "http" | "fake";
  list(): Promise<McpUpstreamList>;
  get(name: string): Promise<McpUpstreamView | null>;
  /** The effective settings (disabled ones included), for the relay. Null when unknown. */
  resolve(name: string): Promise<EffectiveUpstream | null>;
  /** Operator only. `expectedVersion` null creates; a number must match the stored version. */
  set(
    actor: Actor,
    name: string,
    fields: McpUpstreamFields,
    expectedVersion: number | null,
  ): Promise<McpUpstreamView>;
  disable(actor: Actor, name: string, expectedVersion?: number | null): Promise<McpUpstreamView>;
  enable(actor: Actor, name: string, expectedVersion?: number | null): Promise<McpUpstreamView>;
  reset(
    actor: Actor,
    name: string,
    expectedVersion?: number | null,
  ): Promise<{ removed: McpUpstreamFields; upstream: McpUpstreamView | null }>;
  /** `initialize` then `tools/list`, shown with the policy's verdict on each tool. Stores nothing. */
  check(name: string): Promise<McpUpstreamCheckResult>;
  /**
   * The protocol era of an upstream (spec 175 D9): `server/discover` once per address, cached
   * until the URL or transport changes. `refresh` probes again (the operator's Check). Throws
   * `McpUpstreamError` when the upstream cannot be reached; nothing is cached then.
   */
  protocolEra(
    up: EffectiveUpstream,
    port: McpUpstreamPort,
    target: McpUpstreamTarget,
    options?: { readonly refresh?: boolean },
  ): Promise<UpstreamEraInfo>;
  /** Remembers how many tools the upstream last listed (a relayed `tools/list` or a Check). */
  noteToolCount(name: string, count: number): void;
}

type Src = "file" | "app" | null;

interface Merged {
  readonly view: McpUpstreamView;
  readonly effective: EffectiveUpstream | null;
}

const EMPTY_SOURCES: McpUpstreamSources = {
  url: null,
  transport: null,
  enabled: null,
  description: null,
  headers: null,
  timeoutMs: null,
  policy: null,
  allowTools: null,
  offered: null,
  limits: null,
  delegation: null,
};

const present = (f: McpUpstreamFields): boolean => Object.keys(f).length > 0;

interface Memory {
  toolCount: number | null;
  lastCheck: McpUpstreamView["lastCheck"];
  /** What the era probe found, for the address it probed (a changed address drops it). */
  era?: { readonly key: string; readonly info: UpstreamEraInfo } | null;
}

const eraKeyOf = (url: string | null, transport: string): string => `${transport}|${url ?? ""}`;

/** Merges one upstream. Pure: header status and memory are added by the caller. */
export const mergeUpstream = (
  name: string,
  file: McpUpstreamFileEntry | undefined,
  record: McpUpstreamRecord | undefined,
  readEnv: UpstreamEnvReader,
  memory: Memory = { toolCount: null, lastCheck: null },
  limitStatus: (name: string, own: GatewayLimits | undefined) => LimitStatus = () => ({
    perCaller: null,
    perUpstream: null,
  }),
): Merged | null => {
  const live = record && !record.removed ? record : undefined;
  if (!file && !live) return null;
  const app: McpUpstreamFields = live?.fields ?? {};
  const pick = <T>(a: T | undefined, f: T | undefined, d: T): { v: T; s: Src } =>
    a !== undefined
      ? { v: a, s: "app" }
      : f !== undefined
        ? { v: f, s: "file" }
        : { v: d, s: null };
  const url = pick<string | null>(app.url, file?.url, null);
  const transport = pick(app.transport, file?.transport, DEFAULT_UPSTREAM_TRANSPORT);
  const enabled = pick(app.enabled, file?.enabled, true);
  const description = pick(app.description, file?.description, "");
  const headers = pick(app.headers, file?.headers, []);
  const timeoutMs = pick(app.timeoutMs, file?.timeoutMs, DEFAULT_UPSTREAM_TIMEOUT_MS);
  const policy = pick(app.policy, file?.policy, DEFAULT_TOOL_POLICY);
  const allowTools = pick(app.allowTools, file?.allowTools, []);
  const offered = pick(app.offered, file?.offered, []);
  const limits = pick<GatewayLimits | undefined>(app.limits, file?.limits, undefined);
  const delegation = pick<UpstreamDelegation | undefined>(
    app.delegation,
    file?.delegation,
    undefined,
  );

  const headerViews = headers.v.map((h) => {
    const value = h.valueRef.kind === "env" ? readEnv(h.valueRef.name) : undefined;
    return {
      name: h.name,
      valueRef: { kind: h.valueRef.kind, name: h.valueRef.name },
      status: value !== undefined && value !== "" ? ("set" as const) : ("missing" as const),
    };
  });
  const missing = headerViews.find((h) => h.status === "missing");
  const status = !enabled.v
    ? "disabled"
    : missing
      ? `header-missing:${missing.valueRef.name}`
      : "ok";

  const view: McpUpstreamView = {
    name,
    origin: file ? "file" : "app",
    version: live ? live.version : null,
    url: url.v,
    transport: transport.v,
    enabled: enabled.v,
    description: description.v,
    headers: headerViews,
    timeoutMs: timeoutMs.v,
    policy: policy.v,
    allowTools: [...allowTools.v],
    offered: offered.v.map((o) => ({ tool: o.tool, effect: o.effect })),
    sources: {
      ...EMPTY_SOURCES,
      url: url.s,
      transport: transport.s,
      enabled: enabled.s ?? (file ? "file" : "app"),
      description: description.s,
      headers: headers.s,
      timeoutMs: timeoutMs.s,
      policy: policy.s,
      allowTools: allowTools.s,
      offered: offered.s,
      limits: limits.s,
      delegation: delegation.s,
    },
    status,
    toolCount: memory.toolCount,
    lastCheck: memory.lastCheck,
    protocolEra:
      memory.era && memory.era.key === eraKeyOf(url.v, transport.v)
        ? {
            era: memory.era.info.era,
            checkedAt: memory.era.info.checkedAt,
            tasks: memory.era.info.tasks,
          }
        : null,
    limits: limitStatus(name, limits.v),
    delegation: delegation.v ?? null,
    overrides: app,
  };
  const effective: EffectiveUpstream | null =
    url.v === null
      ? null
      : {
          name,
          url: url.v,
          transport: transport.v,
          enabled: enabled.v,
          description: description.v,
          headers: headers.v,
          timeoutMs: timeoutMs.v,
          policy: policy.v,
          allowTools: allowTools.v,
          offered: offered.v,
          limits: limits.v ?? {},
          ...(delegation.v ? { delegation: delegation.v } : {}),
        };
  return { view, effective };
};

export interface GatewayUpstreamServiceOptions {
  readonly store: GatewayStorePort;
  readonly clock: () => Date;
  /** `fake` marks the demo (shown in the list); default `http`. */
  readonly mode?: "http" | "fake";
  /** The file's entries (the baseline); empty with no file. */
  readonly fileEntries?: readonly McpUpstreamFileEntry[];
  /** Adapters by transport. */
  readonly adapters: Readonly<Record<string, McpUpstreamPort>>;
  /** Reads a header's variable by name. Default: process.env. */
  readonly readEnv?: UpstreamEnvReader;
  /** Limits in force for an upstream with the bucket's fill (spec 178 D4); default: none. */
  readonly limitStatus?: (name: string, own: GatewayLimits | undefined) => LimitStatus;
  /**
   * The delegation adapters turned on (spec 180 D4). When given, an app record that names another
   * adapter is refused (422) so it cannot fail every call later; absent: not checked.
   */
  readonly delegationAdapters?: readonly string[];
  /** Called when an upstream's settings change, so the relay drops what it cached for it. */
  readonly onChanged?: (name: string) => void;
}

const idOf = (name: string): string => `mcp-upstream:${name}`;
const PAGE = 100;

const invalid = (paths: string[]): GatewayError =>
  new GatewayError("mcp_upstream.invalid", `invalid MCP server settings: ${paths.join(", ")}`);

const SAFE_DETAIL_MAX = 200;

export const createGatewayUpstreams = (
  opts: GatewayUpstreamServiceOptions,
): GatewayUpstreamService => {
  const files = new Map((opts.fileEntries ?? []).map((e) => [e.name, e]));
  const readEnv: UpstreamEnvReader = opts.readEnv ?? ((n) => process.env[n]);
  const memory = new Map<string, Memory>();
  const mem = (name: string): Memory => memory.get(name) ?? { toolCount: null, lastCheck: null };

  const loadRecords = async (): Promise<Map<string, McpUpstreamRecord>> => {
    const out = new Map<string, McpUpstreamRecord>();
    let cursor: string | undefined;
    for (let i = 0; i < 50; i++) {
      const res = await opts.store.query<McpUpstreamRecord>(
        "mcp-upstream",
        {},
        { limit: PAGE, ...(cursor ? { cursor } : {}) },
      );
      for (const r of res.items) out.set(r.name, r);
      if (!res.nextCursor) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  const mergeOne = (name: string, record: McpUpstreamRecord | undefined): Merged | null =>
    mergeUpstream(name, files.get(name), record, readEnv, mem(name), opts.limitStatus);

  const one = async (
    name: string,
  ): Promise<{ merged: Merged | null; record?: McpUpstreamRecord }> => {
    const record = await opts.store.get<McpUpstreamRecord>("mcp-upstream", idOf(name));
    return { merged: mergeOne(name, record ?? undefined), ...(record ? { record } : {}) };
  };

  const guard = (actor: Actor, name: string): void => {
    if (actor.kind !== "operator") {
      throw new GatewayError("not-operator", "only an operator can change MCP servers");
    }
    if (!MCP_UPSTREAM_NAME_PATTERN.test(name)) {
      throw new GatewayError("mcp_upstream.invalid", "invalid MCP server settings: name");
    }
  };

  const conflict = (): GatewayError =>
    new GatewayError(
      "mcp_upstream.conflict",
      "The MCP server settings changed; reload and try again.",
    );

  const notFound = (): GatewayError =>
    new GatewayError("mcp_upstream.not_found", "That MCP server is not set up.");

  const write = async (
    actor: Actor,
    name: string,
    fields: McpUpstreamFields,
    existing: McpUpstreamRecord | undefined,
    checkVersion: number | null | undefined,
  ): Promise<McpUpstreamView | null> => {
    const live = existing && !existing.removed ? existing : undefined;
    if (checkVersion !== undefined && (live?.version ?? null) !== checkVersion) throw conflict();
    const now = opts.clock();
    const removed = !present(fields);
    if (removed && !existing) return (await one(name)).merged?.view ?? null;
    const next: McpUpstreamRecord = {
      id: idOf(name),
      version: existing ? existing.version + 1 : 1,
      createdAt: existing?.createdAt ?? now,
      name,
      fields,
      removed,
      updatedAt: now.toISOString(),
      updatedBy: actorKeyOf(actor),
    };
    try {
      if (existing) await opts.store.compareAndSet("mcp-upstream", next.id, existing.version, next);
      else await opts.store.put("mcp-upstream", next);
    } catch (err) {
      if (isStoreError(err, "Exists") || isStoreError(err, "VersionConflict")) throw conflict();
      throw err;
    }
    opts.onChanged?.(name);
    return (await one(name)).merged?.view ?? null;
  };

  const requireOne = async (name: string) => {
    const got = await one(name);
    if (!got.merged) throw notFound();
    return got as { merged: Merged; record?: McpUpstreamRecord };
  };

  const setEnabled = async (
    actor: Actor,
    name: string,
    on: boolean,
    expectedVersion: number | null | undefined,
  ): Promise<McpUpstreamView> => {
    guard(actor, name);
    const { record } = await requireOne(name);
    const live = record && !record.removed ? record : undefined;
    const base: McpUpstreamFields = { ...(live?.fields ?? {}) };
    if (on) delete base.enabled;
    else base.enabled = false;
    const view = await write(actor, name, base, record, expectedVersion);
    if (!view) throw notFound();
    return view;
  };

  const protocolEra: GatewayUpstreamService["protocolEra"] = async (
    up,
    port,
    target,
    options = {},
  ) => {
    const key = eraKeyOf(up.url, up.transport);
    const known = mem(up.name).era;
    if (!options.refresh && known && known.key === key) return known.info;
    const info = await probeUpstreamEra(port, target, opts.clock());
    memory.set(up.name, { ...mem(up.name), era: { key, info } });
    return info;
  };

  /** The Check result's tool part: each tool with the policy's verdict and the operator's offer. */
  const checkedTools = (
    up: EffectiveUpstream,
    tools: readonly UpstreamTool[],
  ): Partial<McpUpstreamCheckResult> => ({
    missingOffered: up.offered.map((o) => o.tool).filter((n) => !tools.some((t) => t.name === n)),
    tools: tools.map((t) => {
      const d = toolDecision(up.policy, up.allowTools, t.name, t);
      const o = up.offered.find((x) => x.tool === t.name);
      return {
        offer: o ? { effect: o.effect, state: extStateOf(up, t).state } : null,
        name: t.name,
        description: t.description,
        readOnlyHint: t.readOnlyHint,
        annotations: { ...t.annotations },
        allowed: d.allowed,
        reason: d.reason,
      };
    }),
  });

  const detailOf = (err: unknown): string =>
    (isMcpUpstreamError(err) ? err.message : "the call failed").slice(0, SAFE_DETAIL_MAX);

  return {
    mode: opts.mode ?? "http",

    async list() {
      const records = await loadRecords();
      const names = new Set([...files.keys(), ...records.keys()]);
      const upstreams: McpUpstreamView[] = [];
      for (const n of [...names].sort()) {
        const m = mergeOne(n, records.get(n));
        if (m) upstreams.push(m.view);
      }
      return {
        mode: opts.mode ?? "http",
        readOnly: false,
        note:
          opts.mode === "fake"
            ? "Demo mode: servers at demo.example.internal reach the built-in demo server; any other address is unreachable."
            : null,
        upstreams,
      };
    },

    async get(name) {
      if (!MCP_UPSTREAM_NAME_PATTERN.test(name)) return null;
      return (await one(name)).merged?.view ?? null;
    },

    async resolve(name) {
      if (!MCP_UPSTREAM_NAME_PATTERN.test(name)) return null;
      return (await one(name)).merged?.effective ?? null;
    },

    async set(actor, name, fields, expectedVersion) {
      guard(actor, name);
      const parsed = mcpUpstreamFieldsSchema.safeParse(fields);
      if (!parsed.success) {
        throw invalid([
          ...new Set(parsed.error.issues.map((i) => i.path.map(String).join(".") || "(fields)")),
        ]);
      }
      const next: McpUpstreamFields = Object.fromEntries(
        Object.entries(parsed.data).filter(([, v]) => v !== undefined),
      );
      const { record } = await one(name);
      const live = record && !record.removed ? record : undefined;
      if (next.enabled === undefined && live?.fields.enabled !== undefined) {
        next.enabled = live.fields.enabled;
      }
      // The result must have a URL, and an adapter for its transport must exist.
      const trial = mergeUpstream(
        name,
        files.get(name),
        {
          ...(record ?? { id: idOf(name), version: 1, createdAt: opts.clock() }),
          name,
          fields: next,
          removed: false,
          updatedAt: "",
          updatedBy: "",
        } as McpUpstreamRecord,
        () => "x",
      );
      const bad: string[] = [];
      if (trial?.view.url == null) bad.push("url");
      if (trial && opts.adapters[trial.view.transport] === undefined) bad.push("transport");
      const wanted = trial?.view.delegation?.adapter;
      if (wanted && opts.delegationAdapters && !opts.delegationAdapters.includes(wanted)) {
        bad.push("delegation.adapter");
      }
      if (bad.length > 0) throw invalid(bad);
      const view = await write(actor, name, next, record, expectedVersion);
      if (!view) throw notFound();
      return view;
    },

    disable: (actor, name, expectedVersion) => setEnabled(actor, name, false, expectedVersion),
    enable: (actor, name, expectedVersion) => setEnabled(actor, name, true, expectedVersion),

    async reset(actor, name, expectedVersion) {
      guard(actor, name);
      const { record } = await requireOne(name);
      const live = record && !record.removed ? record : undefined;
      const removed = live?.fields ?? {};
      const view = await write(actor, name, {}, record, expectedVersion);
      return { removed, upstream: view };
    },

    noteToolCount(name, count) {
      memory.set(name, { ...mem(name), toolCount: count });
    },

    protocolEra,

    async check(name) {
      const at = opts.clock().toISOString();
      const got = await one(name);
      const up = got.merged?.effective;
      if (!got.merged) throw notFound();
      const finish = (
        result: McpUpstreamCheckResult["result"],
        detail: string | null,
        extra: Partial<McpUpstreamCheckResult> = {},
      ): McpUpstreamCheckResult => {
        const toolCount = extra.tools ? extra.tools.length : mem(name).toolCount;
        memory.set(name, { ...mem(name), toolCount, lastCheck: { result, at, detail } });
        return {
          name,
          result,
          detail,
          at,
          missingHeaders: [],
          tools: [],
          missingOffered: [],
          ...extra,
        };
      };
      if (!up) return finish("error", "The server has no URL.");
      if (!up.enabled) return finish("disabled", null);
      // Check acts for no caller, so it has no one to get a delegated credential for, and it never
      // sends the configured header instead (spec 180 D9).
      if (up.delegation) {
        return finish(
          "error",
          "This server uses delegated credentials; Check cannot send one. Call a tool to test it.",
        );
      }
      const built = buildTarget(up, readEnv);
      if (!built.ok) {
        return finish("header-missing", `header variable not set: ${built.missing.join(", ")}`, {
          missingHeaders: [...built.missing],
        });
      }
      try {
        const port = adapterFor(opts.adapters, up.transport);
        // One `server/discover` says which era the server speaks (spec 175 D9); a 2026-era server
        // has no handshake, so its tools are listed statelessly.
        const found = await protocolEra(up, port, built.target, { refresh: true });
        if (found.era === "2026") {
          const tools = await listAllTools(port, built.target, {}, true);
          return finish("ok", null, checkedTools(up, tools));
        }
        const init: JsonRpcMessage = {
          jsonrpc: "2.0",
          id: "gateway-check-init",
          method: "initialize",
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "infra-plane-gateway-check", version: "0.0.0" },
          },
        };
        const res = await port.send(built.target, init);
        if (res.kind !== "response" || res.message.error) {
          return finish("error", "The server refused initialize.");
        }
        const session = res.sessionId ? { sessionId: res.sessionId } : {};
        await port.send(
          built.target,
          { jsonrpc: "2.0", method: "notifications/initialized" },
          session,
        );
        const tools = await listAllTools(port, built.target, session);
        return finish("ok", null, checkedTools(up, tools));
      } catch (err) {
        const code = isMcpUpstreamError(err) ? err.code : "error";
        return finish(code, detailOf(err));
      }
    },
  };
};
