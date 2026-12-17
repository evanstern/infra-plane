// The MCP auth gateway's relay (ADR-0070, spec 077): one JSON-RPC message in, one reply out. It
// authenticates the caller through the caller-auth port, checks that the key lists the upstream,
// applies the upstream's tool policy and method allow-list, relays through the upstream port, and
// writes ONE audit entry per message with the final outcome: no arguments and no results, only a
// SHA-256 of the arguments (D7). The HTTP surface (apps/mcp) only moves bytes in and out.
import { createHash } from "node:crypto";
import {
  type Actor,
  type AuditGuard,
  bundleMatches,
  type ErrorCode,
  type ExtCallOutcome,
  type ExtCallRequest,
  type ExtCatalog,
  type ExtToolEntry,
  errorEnvelope,
  extOperationId,
  GATEWAY_RPC_CODES,
  GUARD_META_KEY,
  type GuardNote,
  isGatewayMethod,
  isGatewayModernMethod,
  MCP_LEGACY_VERSIONS,
  MCP_META,
  MCP_MODERN_VERSIONS,
  MCP_RPC_CODES,
  MCP_UPSTREAM_NAME_PATTERN,
  mcpEraOf,
  qualifiedToolName,
  SEARCH_LIMIT_MAX,
  SEARCH_QUERY_MAX,
  SEARCH_TOOL_NAME,
  splitQualifiedToolName,
  statusOf,
  TOOL_CACHE_TTL_MS,
  traceContextOf,
} from "@infra-plane/contracts";
import type { EffectiveBundle, GatewayBundleService } from "./bundles.js";
import {
  adapterFor,
  buildTarget,
  type EffectiveUpstream,
  listAllTools,
  type UpstreamEnvReader,
} from "./client.js";
import type { DelegationBroker, DelegationCaller, IssuedDelegation } from "./delegation.js";
import { withMeta } from "./era.js";
import { GatewayError } from "./errors.js";
import { extStateOf, renderExtResult, usableInputSchema } from "./ext.js";
import { inputRequestKinds, inputRequestTexts } from "./mrtr.js";
import {
  filterToolsReply,
  policyNeedsTools,
  toolDecision,
  toolsOfReply,
  type UpstreamTool,
} from "./policy.js";
import type { GatewayAuditPort } from "./ports/audit.js";
import { callerReaches, type GatewayCallerAuthPort } from "./ports/gateway-caller-auth.js";
import type { GatewayGuardPort } from "./ports/guard.js";
import { type GatewayHookPort, type HookResult, hookApplies } from "./ports/hook.js";
import {
  isMcpUpstreamError,
  type JsonRpcMessage,
  type McpSendOptions,
  McpUpstreamError,
  type McpUpstreamPort,
} from "./ports/mcp-upstream.js";
import type { ExtAction, GatewayPolicyPort } from "./ports/policy.js";
import type { SearchableTool, ToolSearchProvider, ToolSearchResult } from "./ports/tool-search.js";
import {
  type BucketRequest,
  bucketKey,
  type GatewayLimitDefaults,
  type RateLimiter,
  type TakeResult,
} from "./rate-limit.js";
import type { TaskBindings } from "./tasks.js";
import { createToolCache } from "./tool-cache.js";
import type { GatewayUpstreamService } from "./upstreams.js";
import { actorKeyOf } from "./util/actor-key.js";
import { canonicalJson } from "./util/canonical-json.js";

/** One HTTP request to `/mcp/gateway/:upstream`, as the surface hands it over. */
export interface GatewayRequest {
  readonly httpMethod: string;
  readonly authorization: string | undefined;
  /** An operator session cookie came with the request (refused without a bearer). */
  readonly hasSessionCookie: boolean;
  /** The `:upstream` path segment, as sent. */
  readonly upstream: string;
  /** The `:bundle` path segment of `/mcp/gateway/bundle/:bundle` (spec 178); `upstream` is then unused. */
  readonly bundle?: string;
  /** The parsed JSON body; `undefined` when absent. */
  readonly body: unknown;
  /** True when the body was present but not JSON. */
  readonly bodyInvalid?: boolean;
  readonly sessionId?: string;
  readonly protocolVersion?: string;
  /** `Mcp-Method` (2026-07-28 POSTs): checked against the body (spec 175 D3). */
  readonly mcpMethod?: string;
  /** `Mcp-Name`, as sent (may be base64 sentinel encoded). */
  readonly mcpName?: string;
  /** W3C trace context headers, when the caller sent them (D8). */
  readonly traceparent?: string;
  readonly tracestate?: string;
}

export interface GatewayReply {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  /** The JSON body; null for an empty one (202). */
  readonly body: unknown | null;
}

export interface GatewayService {
  readonly mode: "http" | "fake";
  readonly upstreams: GatewayUpstreamService;
  /** The bundle registry (spec 178); absent when bundles are not wired. */
  readonly bundles?: GatewayBundleService;
  handle(request: GatewayRequest): Promise<GatewayReply>;
  /**
   * The public keys of the delegation adapters that sign their own tokens (spec 180 D5), for
   * `/.well-known/jwks.json`; absent when no delegation adapter is set up.
   */
  delegationKeys?(): Promise<{ keys: Record<string, unknown>[] }>;
  /** Every configured offer with its state now (spec 078 D2, D7); one `tools/list` per server, cached 60 s. */
  extCatalog(): Promise<ExtCatalog>;
  /** One pass-through call, in process, through the same relay code as the HTTP route (D4). */
  callExt(request: ExtCallRequest): Promise<ExtCallOutcome>;
}

export interface GatewayOptions {
  readonly callerAuth: GatewayCallerAuthPort;
  readonly upstreams: GatewayUpstreamService;
  /** Bundles served at `/mcp/gateway/bundle/:name` (spec 178 D1); absent: no bundle exists. */
  readonly bundles?: GatewayBundleService;
  readonly adapters: Readonly<Record<string, McpUpstreamPort>>;
  readonly audit: GatewayAuditPort;
  /** Decides each `tools/call` and filters `tools/list` for HTTP callers (ADR-0133); absent: allow. */
  readonly policy?: GatewayPolicyPort;
  /**
   * Screens each relayed `tools/call` result (spec 173 D6) and the text of an upstream's input
   * requests (spec 175 D5), both at stage `tool_result`; absent: nothing is screened.
   */
  readonly guard?: GatewayGuardPort;
  /**
   * Ranks the tools a caller may call for `gateway__search_tools` (spec 178 D2). Absent: tool
   * search is off, no endpoint lists the search tool, and the name is an ordinary unknown tool.
   */
  readonly toolSearch?: ToolSearchProvider;
  /**
   * Counts `tools/call` and `resources/read` against token buckets (spec 178 D4); absent: no
   * limit applies, whatever the settings say.
   */
  readonly limiter?: RateLimiter;
  /** Limits for upstreams that set none of their own (`IP_GATEWAY_RATE_PER_*`). */
  readonly limitDefaults?: GatewayLimitDefaults;
  /** Request and response hooks, run in this order (spec 178 D3); absent: none. */
  readonly hooks?: readonly GatewayHookPort[];
  /** Binds task handles to the caller they were given to (D6); absent: tasks are not relayed. */
  readonly tasks?: TaskBindings;
  /**
   * The canonical resource URL and the protected-resource metadata URL of an endpoint (spec 180
   * D2). Set when OAuth callers are on: the resource goes to the caller-auth adapter as the
   * audience a token may name, and a 401 carries `resource_metadata`. Absent: a bare challenge.
   */
  readonly resources?: GatewayResourceUrls;
  /**
   * Issues delegated credentials for upstreams that set `delegation` (spec 180 D3). Absent: such
   * an upstream refuses every call, never falling back to its configured header (D9).
   */
  readonly delegation?: DelegationBroker;
  /** The operator an agent key acts for, when the caller did not carry one (spec 180 D7). */
  readonly subjectOf?: (actor: Actor) => Promise<string | undefined>;
  readonly clock: () => Date;
  readonly readEnv?: UpstreamEnvReader;
  readonly mode?: "http" | "fake";
}

/** The endpoint a request came to: an upstream's, or a bundle's (spec 180 D2). */
export interface GatewayEndpoint {
  readonly upstream?: string;
  readonly bundle?: string;
}

export interface GatewayResourceUrls {
  resourceUrl(endpoint: GatewayEndpoint): string;
  metadataUrl(endpoint: GatewayEndpoint): string;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const sha256 = (v: unknown): string => createHash("sha256").update(canonicalJson(v)).digest("hex");

const HEADERS = { "cache-control": "no-store" } as const;

const envelopeReply = (code: ErrorCode, extra: Record<string, string> = {}): GatewayReply => ({
  status: statusOf(code),
  headers: { ...HEADERS, ...extra },
  body: errorEnvelope(code),
});

/** A JSON-RPC error reply: HTTP 200, the envelope in `error.data` (D8). */
const rpcRefusal = (
  id: JsonRpcMessage["id"],
  rpcCode: number,
  code: ErrorCode,
  message?: string,
): GatewayReply => {
  const env = errorEnvelope(code, message);
  return {
    status: 200,
    headers: HEADERS,
    body: {
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code: rpcCode, message: env.error.message, data: env },
    },
  };
};

/** What a bundle endpoint answers itself; the rest is relayed to the tool's upstream. */
const BUNDLE_METHODS: readonly string[] = [
  "initialize",
  "notifications/initialized",
  "ping",
  "tools/list",
  "tools/call",
];
const BUNDLE_MODERN_METHODS: readonly string[] = ["server/discover", "tools/list", "tools/call"];

/** The one extra tool every endpoint offers when tool search is on (spec 178 D2). */
const SEARCH_TOOL_DEF = {
  name: SEARCH_TOOL_NAME,
  description:
    "Find the tools you may call by describing what you want to do. Returns the best matches " +
    "with their input schemas; call a match by its name.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", maxLength: SEARCH_QUERY_MAX },
      limit: { type: "integer", minimum: 1, maximum: SEARCH_LIMIT_MAX },
    },
    required: ["query"],
  },
  annotations: { readOnlyHint: true },
} as const;

/** The search call's arguments, or null when they are not a query and an optional limit of 1 to 10. */
const parseSearchArgs = (raw: unknown): { query: string; limit: number } | null => {
  if (!isObject(raw)) return null;
  const q = raw.query;
  if (typeof q !== "string" || q.trim() === "" || q.length > SEARCH_QUERY_MAX) return null;
  const l = raw.limit;
  if (l === undefined) return { query: q, limit: SEARCH_LIMIT_MAX };
  if (typeof l !== "number" || !Number.isInteger(l) || l < 1 || l > SEARCH_LIMIT_MAX) return null;
  return { query: q, limit: l };
};

const SEARCH_BAD_ARGS = `Send a query (1 to ${SEARCH_QUERY_MAX} characters) and, optionally, a limit of 1 to ${SEARCH_LIMIT_MAX}.`;

const ACCEPTED: GatewayReply = { status: 202, headers: HEADERS, body: null };

type Outcome = "allowed" | "succeeded" | "refused" | "failed" | "input_required";

/** A JSON-RPC error with its own HTTP status and `data` (the 2026-07-28 refusals, spec 175). */
const rpcStatusRefusal = (
  id: JsonRpcMessage["id"],
  status: number,
  rpcCode: number,
  message: string,
  data: unknown,
): GatewayReply => ({
  status,
  headers: HEADERS,
  body: { jsonrpc: "2.0", id: id ?? null, error: { code: rpcCode, message, data } },
});

/** A header value, with the `=?base64?...?=` sentinel of the revision decoded. */
const decodeHeaderValue = (value: string): string => {
  const m = /^=\?base64\?(.*)\?=$/.exec(value);
  if (!m) return value;
  try {
    return Buffer.from(m[1] ?? "", "base64").toString("utf8");
  } catch {
    return value;
  }
};

/** The body field `Mcp-Name` mirrors, by method (streamable-http, standard request headers). */
const nameSourceOf = (method: string, params: Record<string, unknown>): string | undefined => {
  if (method === "tools/call" || method === "prompts/get") {
    return typeof params.name === "string" ? params.name : undefined;
  }
  if (method === "resources/read") return typeof params.uri === "string" ? params.uri : undefined;
  return undefined;
};

const hasModernVersion = (v: string | undefined): boolean =>
  v !== undefined && MCP_MODERN_VERSIONS.includes(v);

/** The text of a `tools/call` result the guard reads: its text blocks and its structured content. */
const textOfToolResult = (result: unknown): string => {
  const r = isObject(result) ? result : {};
  const parts: string[] = [];
  if (Array.isArray(r.content)) {
    for (const b of r.content) {
      if (isObject(b) && typeof b.text === "string") parts.push(b.text);
    }
  }
  if (r.structuredContent !== undefined) {
    try {
      parts.push(JSON.stringify(r.structuredContent));
    } catch {
      // Not serialisable: nothing to read.
    }
  }
  return parts.join("\n");
};

interface Screened {
  readonly decision: "pass" | "flag" | "block";
  readonly reasons: readonly GuardNote["reasons"][number][];
  readonly mark: AuditGuard;
}

/**
 * Asks the guard about one relayed result. A guard that throws counts as the `tool_result` stage's
 * default, closed: a flag with `guard-unavailable`, never a block (spec 173 D4). A pass is marked
 * only when it carries reasons (an audit note).
 */
const screenResult = async (
  guard: GatewayGuardPort,
  server: string,
  tool: string,
  result: unknown,
): Promise<Screened> => {
  const id = extOperationId(server, tool);
  let decision: Screened["decision"];
  let reasons: GuardNote["reasons"];
  let adapter: string;
  try {
    const v = await guard.check({
      stage: "tool_result",
      text: textOfToolResult(result),
      origin: { kind: "tool", id },
      tool: id,
    });
    decision = v.decision;
    reasons = [...v.reasons];
    adapter = v.adapter;
  } catch {
    decision = "flag";
    reasons = [{ code: "guard-unavailable", message: "The guard could not screen this result." }];
    adapter = "guard";
  }
  return {
    decision,
    reasons,
    mark: {
      taint: decision === "pass" ? "clean" : "tainted",
      verdicts: [{ stage: "tool_result", decision, reasons, adapter }],
    },
  };
};

/** The reply with the guard's note in `result._meta` (spec 173 D6). */
const withGuardMeta = (message: JsonRpcMessage, note: GuardNote): JsonRpcMessage => {
  const result = isObject(message.result) ? message.result : {};
  const meta = isObject(result._meta) ? result._meta : {};
  return { ...message, result: { ...result, _meta: { ...meta, [GUARD_META_KEY]: note } } };
};

export const createGateway = (opts: GatewayOptions): GatewayService => {
  const readEnv: UpstreamEnvReader = opts.readEnv ?? ((n) => process.env[n]);
  const cache = createToolCache(opts.clock);
  const cacheKey = (up: EffectiveUpstream) => `${up.transport}|${up.url}`;

  /** Who a call acts for and through (spec 180 D3): the operator, and the agent when there is one. */
  const delegateOf = async (actor: Actor, known?: string): Promise<DelegationCaller> => {
    if (actor.kind === "operator") {
      return { subject: actor.subject, actor: { kind: "operator", id: actor.subject } };
    }
    if (actor.kind === "agent") {
      const subject = known ?? (await opts.subjectOf?.(actor));
      return { subject, actor: { kind: "agent", id: actor.keyId } };
    }
    return { subject: undefined, actor: { kind: "agent", id: "anonymous" } };
  };

  /**
   * The target of a call to `up`: its configured headers, or for an upstream that sets `delegation`
   * the same headers without `Authorization` plus a delegated bearer token (spec 180 D3). Without a
   * caller to act for, or when the exchange fails, the answer is a refusal: an upstream configured
   * for delegation never gets its shared credential (D9).
   */
  type TargetResult =
    | (Extract<ReturnType<typeof buildTarget>, { ok: true }> & {
        readonly delegated?: IssuedDelegation;
        readonly refused?: undefined;
      })
    | { readonly ok: false; readonly missing: readonly string[]; readonly refused?: undefined }
    | { readonly ok: false; readonly refused: GatewayError; readonly missing?: undefined };
  const targetFor = async (
    up: EffectiveUpstream,
    caller: DelegationCaller | undefined,
  ): Promise<TargetResult> => {
    if (!up.delegation) return buildTarget(up, readEnv);
    if (!opts.delegation || !caller) {
      return {
        ok: false,
        refused: new GatewayError(
          "delegation.unavailable",
          "This server uses delegated credentials and the call has no one to act for.",
        ),
      };
    }
    // Header values are checked first, so a missing one costs no exchange.
    const built = buildTarget(
      { ...up, headers: up.headers.filter((h) => h.name.toLowerCase() !== "authorization") },
      readEnv,
    );
    if (!built.ok) return built;
    let issued: IssuedDelegation;
    try {
      issued = await opts.delegation.tokenFor(up.delegation, caller);
    } catch (err) {
      return {
        ok: false,
        refused:
          err instanceof GatewayError
            ? err
            : new GatewayError("delegation.unavailable", "A delegated credential failed."),
      };
    }
    return {
      ok: true,
      target: {
        ...built.target,
        headers: { ...built.target.headers, Authorization: `Bearer ${issued.token}` },
      },
      delegated: issued,
    };
  };

  /** The tools of an upstream for a policy decision: cached 60 s, fetched when stale. */
  const toolsFor = async (
    up: EffectiveUpstream,
    port: McpUpstreamPort,
    target: Parameters<typeof listAllTools>[1],
    options: McpSendOptions,
    modern = false,
  ): Promise<readonly UpstreamTool[]> => {
    const hit = cache.get(up.name, cacheKey(up));
    if (hit) return hit;
    const tools = await listAllTools(port, target, options, modern);
    cache.set(up.name, cacheKey(up), tools);
    opts.upstreams.noteToolCount(up.name, tools.length);
    return tools;
  };

  const record = async (
    actor: Actor,
    tool: string,
    target: Record<string, unknown> | null,
    args: unknown,
    outcome: Outcome,
    reason: string | null,
    planId: string | null = null,
    authz?: { decision: "allow" | "deny"; policyIds: string[] },
    guard?: AuditGuard,
  ): Promise<boolean> => {
    try {
      await opts.audit.record({
        kind: "change",
        actor,
        surface: "gateway",
        tool,
        target,
        args,
        outcome,
        reason,
        ...(planId === null ? {} : { planId }),
        ...(authz === undefined ? {} : { authz }),
        ...(guard === undefined ? {} : { guard }),
      });
      return true;
    } catch {
      return false;
    }
  };

  const auditDown = (): GatewayReply => envelopeReply("store-unavailable");

  /** What one message needs once the caller is known (a key over HTTP, or the app in process). */
  interface DispatchInput {
    readonly actor: Actor;
    /** True when the caller may reach this upstream name (a key's `upstreams`; the app: always). */
    readonly reaches: (upstream: string) => boolean;
    readonly upstream: string;
    /** Set on a bundle endpoint: the bundle's name (spec 178). */
    readonly bundle?: string;
    /** The operator the caller acts for (an agent key's owner, an OAuth `sub`); spec 180 D3. */
    readonly subject?: string;
    /** The caller's headers were already checked against the body (an inner call of a bundle). */
    readonly headersChecked?: boolean;
    readonly body: unknown;
    readonly bodyInvalid?: boolean;
    readonly sessionId?: string;
    readonly protocolVersion?: string;
    /** The bundle this call came through (an inner call of a bundle endpoint); scopes hooks. */
    readonly viaBundle?: string;
    /** Fields added to the audit target: the surface and operation of a pass-through call (D4). */
    readonly auditExtra?: Readonly<Record<string, unknown>>;
    readonly planId?: string | null;
    /** True for a caller over HTTP: the policy port decides its calls and filters its lists. */
    readonly decide?: boolean;
    /** The HTTP headers the 2026-07-28 revision mirrors from the body; present for HTTP callers. */
    readonly headers?: {
      readonly mcpMethod?: string;
      readonly mcpName?: string;
      readonly traceparent?: string;
      readonly tracestate?: string;
    };
  }

  /** The action of a tool by its offer; a tool that is not offered counts as a change. */
  const actionOf = (up: EffectiveUpstream, name: string): ExtAction =>
    up.offered.find((o) => o.tool === name)?.effect === "read" ? "ext.read" : "ext.change";

  const dispatch = async (req: DispatchInput): Promise<GatewayReply> => {
    const actor = req.actor;
    // The message, parsed once, so every later refusal can name its method and be audited.
    const msg = req.bodyInvalid ? undefined : req.body;
    const rpc =
      isObject(msg) && msg.jsonrpc === "2.0" && typeof msg.method === "string"
        ? (msg as unknown as JsonRpcMessage & { method: string })
        : null;
    const method = rpc?.method ?? "invalid";
    const params = rpc && isObject(rpc.params) ? rpc.params : {};
    const isTools = method === "tools/call";
    const argsHash = sha256(isTools ? (params.arguments ?? {}) : (rpc?.params ?? null));
    const subject: Record<string, unknown> = {};
    if (isTools && typeof params.name === "string") subject.tool = params.name;
    if (method === "resources/read" && typeof params.uri === "string")
      subject.resource = params.uri;
    if (method === "prompts/get" && typeof params.name === "string") subject.prompt = params.name;
    const toolName = `gateway.${method}`;
    const started = opts.clock().getTime();
    let authzMark: { decision: "allow" | "deny"; policyIds: string[] } | undefined;
    // What this message adds to its audit target: the trace it belongs to (D8), and for a multi
    // round-trip hop the kinds of request (never their text, D5).
    const hop: Record<string, unknown> = {};
    const trace = traceContextOf(rpc, {
      traceparent: req.headers?.traceparent,
      tracestate: req.headers?.tracestate,
    });
    if (trace) {
      hop.traceparent = trace.traceparent;
      if (trace.tracestate) hop.tracestate = trace.tracestate.slice(0, 512);
    }
    let guardMark: AuditGuard | undefined;
    const finish = async (
      outcome: Outcome,
      reason: string | null,
      reply: GatewayReply,
    ): Promise<GatewayReply> => {
      const ok = await record(
        actor,
        toolName,
        {
          upstream: req.bundle !== undefined ? `bundle/${req.bundle}` : req.upstream,
          ...subject,
          ...hop,
          ...(req.auditExtra ?? {}),
          durationMs: Math.max(0, opts.clock().getTime() - started),
        },
        { argsSha256: argsHash },
        outcome,
        reason,
        req.planId ?? null,
        authzMark,
        guardMark,
      );
      return ok ? reply : auditDown();
    };

    // 2. May this key reach the upstream? Checked before the upstream is looked up, so a key
    //    that does not list a name learns nothing about whether the name exists. A bundle spans
    //    upstreams: the key's reach is applied to each tool's upstream instead (spec 178 D1).
    let bundleDef: EffectiveBundle | null = null;
    let upResolved: EffectiveUpstream | null = null;
    if (req.bundle !== undefined) {
      bundleDef =
        opts.bundles && MCP_UPSTREAM_NAME_PATTERN.test(req.bundle)
          ? await opts.bundles.resolve(req.bundle)
          : null;
      if (!bundleDef) {
        return finish(
          "refused",
          "gateway.unknown_upstream",
          envelopeReply("gateway.unknown_upstream"),
        );
      }
      if (!bundleDef.enabled) {
        return finish(
          "refused",
          "gateway.upstream_disabled",
          envelopeReply("gateway.upstream_disabled"),
        );
      }
    } else {
      if (!req.reaches(req.upstream)) {
        return finish("refused", "gateway.not_allowed", envelopeReply("gateway.not_allowed"));
      }
      upResolved = MCP_UPSTREAM_NAME_PATTERN.test(req.upstream)
        ? await opts.upstreams.resolve(req.upstream)
        : null;
      if (!upResolved) {
        return finish(
          "refused",
          "gateway.unknown_upstream",
          envelopeReply("gateway.unknown_upstream"),
        );
      }
      if (!upResolved.enabled) {
        return finish(
          "refused",
          "gateway.upstream_disabled",
          envelopeReply("gateway.upstream_disabled"),
        );
      }
    }

    // 3. One JSON-RPC request or notification; no batches, no client responses.
    if (!rpc) {
      return finish("refused", "invalid-request", {
        status: 400,
        headers: HEADERS,
        body: {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: GATEWAY_RPC_CODES.invalidRequest,
            message: "Send one JSON-RPC 2.0 request or notification.",
          },
        },
      });
    }
    const isNotification = rpc.id === undefined;
    const refuseRpc = (rpcCode: number, code: ErrorCode, message?: string) =>
      finish(
        "refused",
        code,
        isNotification ? envelopeReply(code) : rpcRefusal(rpc.id, rpcCode, code, message),
      );

    // 3b. Which era is this request (spec 175 D1)? A request names its own protocol version; a
    //     version this build does not serve is answered -32022 with the versions it does.
    const era = mcpEraOf(rpc);
    if (era.era === "unsupported") {
      return finish(
        "refused",
        "unsupported_protocol_version",
        isNotification
          ? envelopeReply("bad-input")
          : rpcStatusRefusal(
              rpc.id,
              400,
              MCP_RPC_CODES.unsupportedProtocolVersion,
              "Unsupported protocol version",
              {
                supported: [...MCP_MODERN_VERSIONS, ...MCP_LEGACY_VERSIONS],
                requested: era.requested,
              },
            ),
      );
    }
    const modern = era.era === "modern";
    const refuseModern = (status: number, rpcCode: number, code: ErrorCode, message?: string) =>
      finish(
        "refused",
        code,
        isNotification
          ? envelopeReply(code)
          : rpcStatusRefusal(
              rpc.id,
              status,
              rpcCode,
              errorEnvelope(code, message).error.message,
              errorEnvelope(code, message),
            ),
      );

    // 3c. The headers the revision mirrors from the body must say what the body says (D3): the
    //     protocol version, `Mcp-Method`, and `Mcp-Name` for calls and reads. A different or
    //     missing one is -32020, whichever source a load balancer in front of us believed.
    if (req.headers !== undefined && !isNotification && req.headersChecked !== true) {
      const h = req.headers;
      const bodyMismatch = modern
        ? req.protocolVersion !== era.version ||
          h.mcpMethod !== rpc.method ||
          (() => {
            const want = nameSourceOf(rpc.method, params);
            return (
              want !== undefined &&
              (h.mcpName === undefined || decodeHeaderValue(h.mcpName) !== want)
            );
          })()
        : // A header naming 2026-07-28 over a body with no 2026 envelope is the same disagreement.
          hasModernVersion(req.protocolVersion);
      if (bodyMismatch) {
        return refuseModern(
          400,
          MCP_RPC_CODES.headerMismatch,
          "gateway.header_mismatch",
          "The MCP request headers do not match the request body.",
        );
      }
    }

    // 4. Method allow-list (D6, D4): one list per era.
    const methodOk = bundleDef
      ? (modern ? BUNDLE_MODERN_METHODS : BUNDLE_METHODS).includes(rpc.method)
      : modern
        ? isGatewayModernMethod(rpc.method)
        : isGatewayMethod(rpc.method);
    if (!methodOk) {
      if (modern) {
        return refuseModern(404, MCP_RPC_CODES.methodNotFound, "gateway.method_not_allowed");
      }
      return refuseRpc(GATEWAY_RPC_CODES.methodNotFound, "gateway.method_not_allowed");
    }

    if (bundleDef) {
      return bundleFlow({
        bundle: bundleDef,
        req,
        rpc,
        params,
        modern,
        isNotification,
        finish,
        refuseRpc,
        refuseModern,
        trace,
        hop,
      });
    }
    const up = upResolved as EffectiveUpstream;

    // 4b. Rate limits (spec 178 D4): only calls and reads count; lists, ping and initialize do not.
    if (rpc.method === "tools/call" || rpc.method === "resources/read") {
      const taken = takeFrom(upstreamBuckets(up, actor));
      if (!taken.ok) {
        hop.limitBucket = taken.bucket;
        return finish(
          "refused",
          "rate_limited",
          limitedReply(rpc.id, isNotification, taken.retryAfterSeconds),
        );
      }
    }

    // 5. The upstream's target. An upstream configured for delegation gets a delegated token for
    //    this caller, or the call is refused (D9). The exchange happens in `acquire`, at the first
    //    moment the upstream is really called: after the bundle, rate-limit, hook and policy checks
    //    that refuse a call, so no credential is issued for a call that is then refused.
    type Acquired =
      | {
          readonly ok: true;
          readonly target: Extract<ReturnType<typeof buildTarget>, { ok: true }>["target"];
          readonly delegated?: IssuedDelegation;
        }
      | { readonly ok: false; readonly reply: Promise<GatewayReply> };
    let acquired: Promise<Acquired> | undefined;
    const acquire = (): Promise<Acquired> => {
      acquired ??= (async (): Promise<Acquired> => {
        const built = await targetFor(
          up,
          up.delegation ? await delegateOf(actor, req.subject) : undefined,
        );
        if (built.refused) {
          const code = built.refused.code;
          const refusedByIdp = code === "delegation.refused";
          return {
            ok: false,
            reply: finish(
              refusedByIdp ? "refused" : "failed",
              code,
              isNotification
                ? envelopeReply(code)
                : rpcRefusal(
                    rpc.id,
                    refusedByIdp ? GATEWAY_RPC_CODES.denied : GATEWAY_RPC_CODES.upstream,
                    code,
                  ),
            ),
          };
        }
        if (!built.ok) {
          // A name only, never a value.
          return {
            ok: false,
            reply: finish(
              "failed",
              "gateway.upstream_error",
              isNotification
                ? envelopeReply("gateway.upstream_error")
                : rpcRefusal(
                    rpc.id,
                    GATEWAY_RPC_CODES.upstream,
                    "gateway.upstream_error",
                    `Header variable not set: ${built.missing.join(", ")}`,
                  ),
            ),
          };
        }
        if (built.delegated) {
          // Ids and times only: never the token (spec 180 D9).
          hop.delegation = {
            adapter: built.delegated.adapter,
            tokenId: built.delegated.tokenId,
            audience: built.delegated.audience,
            expiresAt: built.delegated.expiresAt,
          };
        }
        return built.delegated
          ? { ok: true, target: built.target, delegated: built.delegated }
          : { ok: true, target: built.target };
      })();
      return acquired;
    };
    // Without delegation the target holds no credential to mint: check it now, as before.
    if (!up.delegation) {
      const first = await acquire();
      if (!first.ok) return first.reply;
    }
    let port: McpUpstreamPort;
    try {
      port = adapterFor(opts.adapters, up.transport);
    } catch {
      return finish("failed", "gateway.upstream_error", envelopeReply("gateway.upstream_error"));
    }
    // A 2026-07-28 request has no session: any `Mcp-Session-Id` is dropped, not relayed.
    const options: McpSendOptions = {
      ...(req.sessionId && !modern ? { sessionId: req.sessionId } : {}),
      ...(req.protocolVersion ? { protocolVersion: req.protocolVersion } : {}),
    };
    const callerKey = actorKeyOf(actor);
    const failure = (err: unknown): Promise<GatewayReply> => {
      const code: ErrorCode = !isMcpUpstreamError(err)
        ? "gateway.upstream_error"
        : err.code === "unreachable"
          ? "gateway.upstream_unreachable"
          : err.code === "timeout"
            ? "gateway.upstream_timeout"
            : "gateway.upstream_error";
      return finish(
        "failed",
        code,
        isNotification ? envelopeReply(code) : rpcRefusal(rpc.id, GATEWAY_RPC_CODES.upstream, code),
      );
    };

    // Hooks (spec 178 D3): the request hooks run before policy and the upstream call; what they
    // return is what policy then decides on. Only calls run through hooks.
    const hooksActed: string[] = [];
    let eff: JsonRpcMessage = rpc;
    let effParams: Record<string, unknown> = params;
    let extraHeaders: Readonly<Record<string, string>> = {};
    const hooked = isTools && (opts.hooks?.length ?? 0) > 0;
    const refuseHook = (message: string) => {
      hop.hooks = hooksActed.join(",");
      return refuseRpc(GATEWAY_RPC_CODES.denied, "gateway.hook_refused", message);
    };
    if (hooked) {
      const out = await runHooks(
        "request",
        rpc,
        { upstream: up.name, bundle: req.viaBundle },
        hooksActed,
      );
      if (!out.ok) return refuseHook(out.message);
      eff = out.message;
      effParams = isObject(eff.params) ? eff.params : {};
      extraHeaders = out.headers;
      if (hooksActed.length > 0) hop.hooks = hooksActed.join(",");
      if (effParams.name !== params.name && typeof effParams.name === "string") {
        hop.toolAfterHooks = effParams.name;
      }
    }

    try {
      // 5b. A 2026-era request needs a 2026-era upstream (D9): one `server/discover`, cached per
      //     address. A 2025 upstream cannot serve it, so the caller is told which versions to use.
      let upstreamTasks = false;
      if (modern) {
        const got = await acquire();
        if (!got.ok) return got.reply;
        const found = await opts.upstreams.protocolEra(up, port, got.target);
        upstreamTasks = found.tasks;
        if (found.era !== "2026") {
          return finish(
            "refused",
            "unsupported_protocol_version",
            isNotification
              ? envelopeReply("bad-input")
              : rpcStatusRefusal(
                  rpc.id,
                  400,
                  MCP_RPC_CODES.unsupportedProtocolVersion,
                  "Unsupported protocol version",
                  { supported: [...MCP_LEGACY_VERSIONS], requested: era.version },
                ),
          );
        }
      }
      // Task methods: only when the upstream advertises the extension, and only for a handle this
      // caller was given (D6). A handle nobody here was given is not ours: it is refused alike.
      if (rpc.method === "tasks/get" || rpc.method === "tasks/update") {
        if (!upstreamTasks || !opts.tasks) {
          return refuseModern(404, MCP_RPC_CODES.methodNotFound, "gateway.method_not_allowed");
        }
        const handle = typeof params.taskId === "string" ? params.taskId : "";
        if (handle === "" || !(await opts.tasks.owns(up.name, callerKey, handle))) {
          return refuseRpc(GATEWAY_RPC_CODES.denied, "gateway.task_not_yours");
        }
      }
      if (isTools) {
        const name = typeof effParams.name === "string" ? effParams.name : "";
        if (opts.toolSearch && name === SEARCH_TOOL_NAME) {
          const args = parseSearchArgs(effParams.arguments);
          if (!args) {
            return modern && !isNotification
              ? refuseModern(400, GATEWAY_RPC_CODES.invalidParams, "bad-input", SEARCH_BAD_ARGS)
              : refuseRpc(GATEWAY_RPC_CODES.invalidParams, "bad-input", SEARCH_BAD_ARGS);
          }
          const got = await acquire();
          if (!got.ok) return got.reply;
          const listed = await toolsFor(up, port, got.target, options, modern);
          const visible: SearchableTool[] = [];
          for (const t of listed) {
            if (!toolDecision(up.policy, up.allowTools, t.name, t).allowed) continue;
            if (opts.policy && req.decide === true) {
              const d = await opts.policy.decide(actor, actionOf(up, t.name), {
                server: up.name,
                tool: t.name,
                delegated: up.delegation !== undefined,
              });
              if (!d.allowed) continue;
            }
            visible.push({
              name: t.name,
              description: t.description ?? "",
              inputSchema: isObject(t.raw) ? usableInputSchema(t.raw.inputSchema) : null,
            });
          }
          return runSearch(
            { actor, id: rpc.id, modern, scope: up.name, hop, finish },
            visible,
            args,
          );
        }
        let tool: UpstreamTool | undefined;
        if (policyNeedsTools(up.policy, up.allowTools, name)) {
          const got = await acquire();
          if (!got.ok) return got.reply;
          const tools = await toolsFor(up, port, got.target, options, modern);
          tool = tools.find((t) => t.name === name);
        }
        if (!toolDecision(up.policy, up.allowTools, name, tool).allowed) {
          return refuseRpc(GATEWAY_RPC_CODES.denied, "gateway.tool_not_allowed");
        }
        // Policy (ADR-0133): the same engine that decides core tools decides this one, with the
        // server and tool names as context.
        if (opts.policy && req.decide === true) {
          const action = actionOf(up, name);
          const d = await opts.policy.decide(actor, action, {
            server: up.name,
            tool: name,
            delegated: up.delegation !== undefined,
          });
          if (d.enforcing) {
            authzMark = {
              decision: d.allowed ? "allow" : "deny",
              policyIds: [...d.policyIds],
            };
          }
          if (!d.allowed) {
            return refuseRpc(
              GATEWAY_RPC_CODES.denied,
              "authz.denied",
              d.reason ?? "that tool is not allowed for this caller",
            );
          }
          if (d.wouldDeny && d.wouldDeny.length > 0) {
            const ok = await record(
              actor,
              "authz.would_deny",
              { action, resource: "estate", via: toolName, upstream: up.name, tool: name },
              { action, resource: "estate", policyIds: d.wouldDeny },
              "allowed",
              "a log-only policy would have denied this call",
              null,
              { decision: "allow", policyIds: [...d.wouldDeny] },
            );
            if (!ok) return auditDown();
          }
        }
      }

      // The caller's trace context goes on to a 2026-07-28 upstream in `_meta` (D8).
      const forward: JsonRpcMessage =
        modern && trace
          ? withMeta(eff, {
              [MCP_META.traceparent]: trace.traceparent,
              ...(trace.tracestate ? { [MCP_META.tracestate]: trace.tracestate } : {}),
            })
          : eff;
      // Headers a hook adds go on this one call; their values are in no audit entry.
      // A hook may add headers but not replace the delegated credential (spec 180 D9).
      const final = await acquire();
      if (!final.ok) return final.reply;
      const hookHeaders = final.delegated
        ? Object.fromEntries(
            Object.entries(extraHeaders).filter(([k]) => k.toLowerCase() !== "authorization"),
          )
        : extraHeaders;
      const target =
        Object.keys(hookHeaders).length > 0
          ? { ...final.target, headers: { ...final.target.headers, ...hookHeaders } }
          : final.target;
      const res = await port.send(target, forward, options);
      if (res.kind === "accepted") return finish("succeeded", null, ACCEPTED);
      const sessionHeader: Record<string, string> =
        res.sessionId && !modern ? { "mcp-session-id": res.sessionId } : {};
      let reply = res.message;
      // Response hooks run on a tool's answer before the guard screens it, so the guard sees what
      // the caller would get (spec 178 D3).
      if (hooked && !reply.error) {
        const out = await runHooks(
          "response",
          reply,
          { upstream: up.name, bundle: req.viaBundle, request: eff },
          hooksActed,
        );
        if (!out.ok) return refuseHook(out.message);
        reply = out.message;
        if (hooksActed.length > 0) hop.hooks = hooksActed.join(",");
      }
      // The guard screens a relayed tool result before it leaves the gateway (spec 173 D6): a
      // block refuses it with `guard.blocked`; a flag lets it pass, marked in `_meta`. An
      // `input_required` result carries no tool output: its input requests are screened below (D5).
      const isInputRequired =
        modern && isObject(reply.result) && reply.result.resultType === "input_required";
      if (isTools && opts.guard && !reply.error && !isInputRequired) {
        const toolName = typeof effParams.name === "string" ? effParams.name : "";
        const screened = await screenResult(opts.guard, up.name, toolName, reply.result);
        guardMark = screened.mark;
        if (screened.decision === "block") {
          const why = screened.reasons[0]?.code ?? "guard";
          return refuseRpc(
            GATEWAY_RPC_CODES.denied,
            "guard.blocked",
            `The guard held that result back (${why}).`,
          );
        }
        if (screened.decision === "flag") {
          reply = withGuardMeta(reply, { decision: "flag", reasons: [...screened.reasons] });
        }
      }
      if (rpc.method === "tools/list" && !reply.error) {
        const listed = toolsOfReply(reply);
        if (listed) {
          const isFirstPage = !(typeof params.cursor === "string" && params.cursor !== "");
          if (isFirstPage && listed.nextCursor === null) {
            cache.set(up.name, cacheKey(up), listed.tools);
            opts.upstreams.noteToolCount(up.name, listed.tools.length);
          }
          reply = filterToolsReply(reply, up.policy, up.allowTools);
          if (opts.policy && req.decide === true) {
            reply = await filterByPolicy(reply, up, actor, opts.policy);
          }
          if (opts.toolSearch && isObject(reply.result) && Array.isArray(reply.result.tools)) {
            reply = {
              ...reply,
              result: { ...reply.result, tools: [...reply.result.tools, SEARCH_TOOL_DEF] },
            };
          }
        }
      }
      let outcome: Outcome = "succeeded";
      const result = modern && !reply.error && isObject(reply.result) ? reply.result : null;
      if (result) {
        // D7: a list is filtered per caller, so it is private to them, and no result is fresh for
        // longer than the gateway itself trusts the tool list.
        if (rpc.method === "tools/list" || rpc.method === "server/discover") {
          const ttl = typeof result.ttlMs === "number" && result.ttlMs >= 0 ? result.ttlMs : 0;
          reply = {
            ...reply,
            result: {
              ...result,
              ttlMs: Math.min(Math.floor(ttl), TOOL_CACHE_TTL_MS),
              cacheScope: "private",
            },
          };
        }
        // D6: a task handle belongs to the caller it was given to.
        if (rpc.method === "tools/call" && result.resultType === "task") {
          const handle = typeof result.taskId === "string" ? result.taskId : "";
          const ttlMs = typeof result.ttlMs === "number" ? result.ttlMs : null;
          let bound = false;
          if (handle !== "" && opts.tasks) {
            try {
              await opts.tasks.bind(up.name, callerKey, handle, ttlMs);
              bound = true;
            } catch {
              return finish("failed", "store-unavailable", auditDown());
            }
          }
          // A handle that cannot be bound is not handed on: anyone holding it could poll it.
          if (!bound) return failure(new McpUpstreamError("error", "task handle not bound"));
          hop.resultType = "task";
        }
        // D5: an upstream asking the caller for more input. The text passes the guard; the hop is
        // audited with the kinds of request and no text; the caller's retry is its own call.
        if (
          result.inputRequests !== undefined &&
          (result.resultType === "input_required" || rpc.method === "tasks/get")
        ) {
          const kinds = inputRequestKinds(result.inputRequests);
          if (result.resultType === "input_required") {
            hop.resultType = "input_required";
            hop.inputKinds = kinds.join(",");
            outcome = "input_required";
          }
          let flagged = false;
          if (opts.guard) {
            const guardId =
              isTools && typeof params.name === "string"
                ? extOperationId(up.name, params.name)
                : `ext.${up.name}`;
            for (const text of inputRequestTexts(result.inputRequests)) {
              let verdict: "pass" | "flag" | "block";
              try {
                verdict = (
                  await opts.guard.check({
                    stage: "tool_result",
                    text,
                    origin: { kind: "tool", id: guardId },
                    tool: guardId,
                  })
                ).decision;
              } catch {
                verdict = "block"; // a guard that cannot answer fails closed
              }
              if (verdict === "block") {
                return refuseRpc(GATEWAY_RPC_CODES.denied, "guard.blocked");
              }
              if (verdict === "flag") flagged = true;
            }
          }
          if (flagged) {
            return finish(outcome, "guard flagged an input request", {
              status: 200,
              headers: { ...HEADERS, ...sessionHeader },
              body: reply,
            });
          }
        }
      }
      const out: GatewayReply = {
        status: 200,
        headers: { ...HEADERS, ...sessionHeader },
        body: reply,
      };
      return reply.error
        ? finish("failed", "gateway.upstream_error", out)
        : finish(outcome, null, out);
    } catch (err) {
      return failure(err);
    }
  };

  /** The buckets a call to an upstream draws from (D4): the caller's, and the upstream's own. */
  const upstreamBuckets = (up: EffectiveUpstream, actor: Actor): BucketRequest[] => {
    const defaults = opts.limitDefaults ?? {};
    const perCaller = up.limits.perCaller ?? defaults.perCaller;
    const perUpstream = up.limits.perUpstream ?? defaults.perUpstream;
    return [
      ...(perCaller
        ? [
            {
              key: bucketKey.caller(up.name, actorKeyOf(actor)),
              bucket: "caller" as const,
              limit: perCaller,
            },
          ]
        : []),
      ...(perUpstream
        ? [{ key: bucketKey.upstream(up.name), bucket: "upstream" as const, limit: perUpstream }]
        : []),
    ];
  };

  const bundleBuckets = (bundle: EffectiveBundle, actor: Actor): BucketRequest[] => [
    ...(bundle.limits.perCaller
      ? [
          {
            key: bucketKey.bundleCaller(bundle.name, actorKeyOf(actor)),
            bucket: "bundle-caller" as const,
            limit: bundle.limits.perCaller,
          },
        ]
      : []),
    ...(bundle.limits.perUpstream
      ? [
          {
            key: bucketKey.bundle(bundle.name),
            bucket: "bundle" as const,
            limit: bundle.limits.perUpstream,
          },
        ]
      : []),
  ];

  /** The reply to a call over its limit: 429, Retry-After, and the JSON-RPC error with its code. */
  const limitedReply = (
    id: JsonRpcMessage["id"],
    isNotification: boolean,
    seconds: number,
  ): GatewayReply => {
    const retry = { "retry-after": String(seconds) };
    if (isNotification) return envelopeReply("gateway.rate_limited", retry);
    const env = errorEnvelope("gateway.rate_limited");
    return {
      status: statusOf("gateway.rate_limited"),
      headers: { ...HEADERS, ...retry },
      body: {
        jsonrpc: "2.0",
        id: id ?? null,
        error: { code: GATEWAY_RPC_CODES.rateLimited, message: env.error.message, data: env },
      },
    };
  };

  const takeFrom = (buckets: BucketRequest[]): TakeResult =>
    opts.limiter && buckets.length > 0 ? opts.limiter.take(buckets) : { ok: true };

  /** What a chain of hooks did to one message. */
  type HookRun =
    | {
        readonly ok: true;
        readonly message: JsonRpcMessage;
        readonly headers: Readonly<Record<string, string>>;
      }
    | { readonly ok: false; readonly message: string };

  /**
   * Runs the hooks of one stage in order (spec 178 D3). The first refusal stops the chain; a hook
   * that throws, or replaces a message with something that is not the same call, counts as one.
   * Ids of hooks that acted (replaced, refused, added headers) are noted for the audit; message
   * bodies and header values are not.
   */
  const runHooks = async (
    stage: "request" | "response",
    start: JsonRpcMessage,
    scope: {
      readonly upstream: string;
      readonly bundle: string | undefined;
      readonly request?: JsonRpcMessage;
    },
    acted: string[],
  ): Promise<HookRun> => {
    let message = start;
    const headers: Record<string, string> = {};
    for (const hook of opts.hooks ?? []) {
      if (hook.stage !== stage || !hookApplies(hook, scope.upstream, scope.bundle)) continue;
      let result: HookResult;
      try {
        result = await hook.run({
          stage,
          message,
          upstream: scope.upstream,
          ...(scope.bundle === undefined ? {} : { bundle: scope.bundle }),
          ...(scope.request === undefined ? {} : { request: scope.request }),
        });
      } catch {
        acted.push(hook.id);
        return { ok: false, message: "A gateway hook could not decide." };
      }
      if (result.action === "refuse") {
        acted.push(hook.id);
        return { ok: false, message: result.message.slice(0, 200) };
      }
      if (result.action === "replace") {
        const m = result.message;
        acted.push(hook.id);
        const same =
          isObject(m) &&
          m.jsonrpc === "2.0" &&
          m.id === message.id &&
          (stage === "response" || m.method === message.method);
        const named =
          stage === "response" ||
          (isObject(m.params) && typeof (m.params as Record<string, unknown>).name === "string");
        if (!same || !named) return { ok: false, message: "A gateway hook changed the call." };
        message = m;
      } else if (result.headers && Object.keys(result.headers).length > 0) {
        acted.push(hook.id);
        Object.assign(headers, result.headers);
      }
    }
    return { ok: true, message, headers };
  };

  /** A legacy-era session with an upstream the gateway opens itself (a bundle has none of its own). */
  const openSession = async (
    port: McpUpstreamPort,
    target: Parameters<typeof listAllTools>[1],
  ): Promise<McpSendOptions> => {
    const init: JsonRpcMessage = {
      jsonrpc: "2.0",
      id: "gateway-bundle-init",
      method: "initialize",
      params: {
        protocolVersion: MCP_LEGACY_VERSIONS[0],
        capabilities: {},
        clientInfo: { name: "infra-plane-gateway", version: "0.0.0" },
      },
    };
    const res = await port.send(target, init);
    if (res.kind !== "response" || res.message.error) {
      throw new McpUpstreamError("error", "the server refused initialize");
    }
    const session: McpSendOptions = res.sessionId ? { sessionId: res.sessionId } : {};
    await port.send(target, { jsonrpc: "2.0", method: "notifications/initialized" }, session);
    return session;
  };

  /** The tools of an upstream for a bundle's list: cached 60 s, fetched in the upstream's own era. */
  const listForBundle = async (
    up: EffectiveUpstream,
    caller?: DelegationCaller,
  ): Promise<readonly UpstreamTool[]> => {
    const hit = cache.get(up.name, cacheKey(up));
    if (hit) return hit;
    const built = await targetFor(up, caller);
    if (!built.ok) throw new McpUpstreamError("error", "header variable not set");
    const port = adapterFor(opts.adapters, up.transport);
    const era = await opts.upstreams.protocolEra(up, port, built.target);
    const tools =
      era.era === "2026"
        ? await listAllTools(port, built.target, {}, true)
        : await listAllTools(port, built.target, await openSession(port, built.target));
    cache.set(up.name, cacheKey(up), tools);
    opts.upstreams.noteToolCount(up.name, tools.length);
    return tools;
  };

  interface BundleFlowInput {
    readonly bundle: EffectiveBundle;
    readonly req: DispatchInput;
    readonly rpc: JsonRpcMessage & { method: string };
    readonly params: Record<string, unknown>;
    readonly modern: boolean;
    readonly isNotification: boolean;
    readonly finish: (
      outcome: Outcome,
      reason: string | null,
      reply: GatewayReply,
    ) => Promise<GatewayReply>;
    readonly refuseRpc: (
      rpcCode: number,
      code: ErrorCode,
      message?: string,
    ) => Promise<GatewayReply>;
    readonly refuseModern: (
      status: number,
      rpcCode: number,
      code: ErrorCode,
      message?: string,
    ) => Promise<GatewayReply>;
    readonly trace: ReturnType<typeof traceContextOf>;
    readonly hop: Record<string, unknown>;
  }

  /** A bundle endpoint's own answer to one JSON-RPC request. */
  const localReply = (id: JsonRpcMessage["id"], result: unknown): GatewayReply => ({
    status: 200,
    headers: HEADERS,
    body: { jsonrpc: "2.0", id: id ?? null, result },
  });

  interface SearchCtx {
    readonly actor: Actor;
    readonly id: JsonRpcMessage["id"];
    readonly modern: boolean;
    /** What the audit target names for a fallback row: the upstream or `bundle/<name>`. */
    readonly scope: string;
    readonly hop: Record<string, unknown>;
    readonly finish: BundleFlowInput["finish"];
  }

  /** Ranks `visible` (already filtered by policy) for one search call and answers it locally. */
  const runSearch = async (
    c: SearchCtx,
    visible: readonly SearchableTool[],
    args: { query: string; limit: number },
  ): Promise<GatewayReply> => {
    const provider = opts.toolSearch as ToolSearchProvider;
    const searcher = provider.create();
    let found: ToolSearchResult;
    try {
      await searcher.index(visible);
      found = await searcher.search(args.query, args.limit);
    } catch {
      found = { hits: [], adapter: provider.adapter, fallback: false };
    }
    // The query text is untrusted and never stored: only its length and the adapter.
    c.hop.searchAdapter = found.adapter;
    c.hop.searchQueryLength = args.query.length;
    if (found.fallback) {
      const ok = await record(
        c.actor,
        "gateway.search.fallback",
        { upstream: c.scope, searchAdapter: provider.adapter },
        { argsSha256: sha256(null) },
        "allowed",
        "the search adapter failed; the lexical ranking was used",
      );
      if (!ok) return auditDown();
    }
    const byName = new Map(visible.map((t) => [t.name, t]));
    const results = found.hits.slice(0, args.limit).flatMap((h) => {
      const t = byName.get(h.name);
      return t
        ? [
            {
              name: t.name,
              description: t.description,
              score: Math.round(h.score * 1000) / 1000,
              inputSchema: t.inputSchema,
            },
          ]
        : [];
    });
    const result = {
      content: [{ type: "text", text: JSON.stringify(results) }],
      structuredContent: { results },
      ...(c.modern ? { resultType: "complete" } : {}),
    };
    return c.finish("succeeded", null, localReply(c.id, result));
  };

  /** The tools of a bundle this caller may call, qualified, in the order of the file. */
  const bundleTools = async (
    bundle: EffectiveBundle,
    req: DispatchInput,
  ): Promise<{ name: string; upstream: string; tool: string; raw: Record<string, unknown> }[]> => {
    const out: { name: string; upstream: string; tool: string; raw: Record<string, unknown> }[] =
      [];
    const names = [
      ...new Set(
        bundle.tools.map((t) => /^ext\.([^.]+)\./.exec(t)?.[1]).filter((n) => n !== undefined),
      ),
    ] as string[];
    for (const n of names) {
      if (!req.reaches(n)) continue;
      const up = await opts.upstreams.resolve(n);
      if (!up || !up.enabled) continue;
      let listed: readonly UpstreamTool[];
      try {
        listed = await listForBundle(
          up,
          up.delegation ? await delegateOf(req.actor, req.subject) : undefined,
        );
      } catch {
        continue; // an upstream that cannot be reached contributes no tools
      }
      for (const t of listed) {
        if (!bundleMatches(bundle.tools, n, t.name)) continue;
        if (!toolDecision(up.policy, up.allowTools, t.name, t).allowed) continue;
        if (opts.policy && req.decide === true) {
          const d = await opts.policy.decide(req.actor, actionOf(up, t.name), {
            server: up.name,
            tool: t.name,
            delegated: up.delegation !== undefined,
          });
          if (!d.allowed) continue;
        }
        const raw = isObject(t.raw) ? t.raw : { name: t.name };
        const name = qualifiedToolName(n, t.name);
        out.push({ name, upstream: n, tool: t.name, raw: { ...raw, name } });
      }
    }
    return out;
  };

  const bundleFlow = async (f: BundleFlowInput): Promise<GatewayReply> => {
    const {
      bundle,
      req,
      rpc,
      params,
      modern,
      isNotification,
      finish,
      refuseRpc,
      refuseModern,
      hop,
    } = f;
    const id = rpc.id;
    switch (rpc.method) {
      case "notifications/initialized":
        return finish("succeeded", null, ACCEPTED);
      case "initialize": {
        const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
        const version = MCP_LEGACY_VERSIONS.includes(asked) ? asked : MCP_LEGACY_VERSIONS[0];
        return finish(
          "succeeded",
          null,
          localReply(id, {
            protocolVersion: version,
            capabilities: { tools: {} },
            serverInfo: { name: `infra-plane-bundle-${bundle.name}`, version: "0.0.0" },
            ...(bundle.description === "" ? {} : { instructions: bundle.description }),
          }),
        );
      }
      case "ping":
        return finish("succeeded", null, localReply(id, {}));
      case "server/discover":
        return finish(
          "succeeded",
          null,
          localReply(id, {
            resultType: "complete",
            supportedVersions: [...MCP_MODERN_VERSIONS],
            capabilities: { tools: {} },
            serverInfo: { name: `infra-plane-bundle-${bundle.name}`, version: "0.0.0" },
            ttlMs: 0,
            cacheScope: "private",
          }),
        );
      case "tools/list": {
        const searchOn = opts.toolSearch !== undefined;
        const tools: unknown[] =
          searchOn && bundle.searchOnly ? [] : (await bundleTools(bundle, req)).map((t) => t.raw);
        if (searchOn) tools.push(SEARCH_TOOL_DEF);
        const result: Record<string, unknown> = { tools };
        if (modern)
          Object.assign(result, { resultType: "complete", ttlMs: 0, cacheScope: "private" });
        return finish("succeeded", null, localReply(id, result));
      }
      default: {
        const taken = takeFrom(bundleBuckets(bundle, req.actor));
        if (!taken.ok) {
          hop.limitBucket = taken.bucket;
          return finish(
            "refused",
            "rate_limited",
            limitedReply(id, isNotification, taken.retryAfterSeconds),
          );
        }
        // tools/call: the name is `<upstream>__<tool>`, it must be in the bundle, and the call
        // then goes through the very relay an upstream endpoint uses (policy, guard, audit).
        const name = typeof params.name === "string" ? params.name : "";
        if (opts.toolSearch && name === SEARCH_TOOL_NAME) {
          const args = parseSearchArgs(params.arguments);
          if (!args) {
            return modern && !isNotification
              ? refuseModern(400, GATEWAY_RPC_CODES.invalidParams, "bad-input", SEARCH_BAD_ARGS)
              : refuseRpc(GATEWAY_RPC_CODES.invalidParams, "bad-input", SEARCH_BAD_ARGS);
          }
          const visible = (await bundleTools(bundle, req)).map(
            (t): SearchableTool => ({
              name: t.name,
              description: typeof t.raw.description === "string" ? t.raw.description : "",
              inputSchema: usableInputSchema(t.raw.inputSchema),
            }),
          );
          return runSearch(
            { actor: req.actor, id, modern, scope: `bundle/${bundle.name}`, hop, finish },
            visible,
            args,
          );
        }
        const split = splitQualifiedToolName(name);
        if (!split || !bundleMatches(bundle.tools, split.upstream, split.tool)) {
          return modern && !isNotification
            ? refuseModern(400, GATEWAY_RPC_CODES.invalidParams, "gateway.not_in_bundle")
            : refuseRpc(GATEWAY_RPC_CODES.invalidParams, "gateway.not_in_bundle");
        }
        if (!req.reaches(split.upstream)) {
          return finish("refused", "gateway.not_allowed", envelopeReply("gateway.not_allowed"));
        }
        const target = await opts.upstreams.resolve(split.upstream);
        let session: McpSendOptions = {};
        if (!modern && target?.enabled) {
          try {
            const built = await targetFor(
              target,
              target.delegation ? await delegateOf(req.actor, req.subject) : undefined,
            );
            if (built.ok)
              session = await openSession(
                adapterFor(opts.adapters, target.transport),
                built.target,
              );
          } catch {
            return finish(
              "failed",
              "gateway.upstream_error",
              isNotification
                ? envelopeReply("gateway.upstream_error")
                : rpcRefusal(id, GATEWAY_RPC_CODES.upstream, "gateway.upstream_error"),
            );
          }
        }
        const inner = await dispatch({
          actor: req.actor,
          reaches: req.reaches,
          upstream: split.upstream,
          ...(req.subject !== undefined ? { subject: req.subject } : {}),
          viaBundle: bundle.name,
          body: { ...rpc, params: { ...params, name: split.tool } },
          ...(session.sessionId ? { sessionId: session.sessionId } : {}),
          ...(req.protocolVersion ? { protocolVersion: req.protocolVersion } : {}),
          auditExtra: { ...(req.auditExtra ?? {}), bundle: bundle.name, bundleTool: name },
          planId: req.planId ?? null,
          ...(req.decide === true ? { decide: true } : {}),
          headersChecked: true,
          ...(req.headers
            ? {
                headers: {
                  ...(req.headers.traceparent ? { traceparent: req.headers.traceparent } : {}),
                  ...(req.headers.tracestate ? { tracestate: req.headers.tracestate } : {}),
                },
              }
            : {}),
        });
        // The upstream's own session is not the caller's: it is never handed on.
        const { "mcp-session-id": _drop, ...headers } = inner.headers;
        return { ...inner, headers };
      }
    }
  };

  /** A `tools/list` reply cut to the tools the policy lets this caller call (ADR-0133 decision 6). */
  const filterByPolicy = async (
    message: JsonRpcMessage,
    up: EffectiveUpstream,
    actor: Actor,
    policy: GatewayPolicyPort,
  ): Promise<JsonRpcMessage> => {
    const result = message.result;
    if (!isObject(result) || !Array.isArray(result.tools)) return message;
    const kept: unknown[] = [];
    for (const raw of result.tools) {
      const name = isObject(raw) && typeof raw.name === "string" ? raw.name : null;
      if (name === null) continue;
      const d = await policy.decide(actor, actionOf(up, name), {
        server: up.name,
        tool: name,
        delegated: up.delegation !== undefined,
      });
      if (d.allowed) kept.push(raw);
    }
    return { ...message, result: { ...result, tools: kept } };
  };

  /** The catalog of offers: each upstream's tools are read once (cached) and judged (D2, D7). */
  const extCatalog = async (caller?: DelegationCaller): Promise<ExtCatalog> => {
    const entries: ExtToolEntry[] = [];
    for (const view of (await opts.upstreams.list()).upstreams) {
      if (view.offered.length === 0) continue;
      const up = await opts.upstreams.resolve(view.name);
      if (!up) continue;
      let tools: readonly UpstreamTool[] | null = null;
      let reason = "The server could not be reached.";
      if (up.enabled) {
        // An upstream that uses delegated credentials is listed with a caller's token, or from the
        // list a caller's call already cached; with neither it is unreachable (spec 180 D9).
        const cached = up.delegation && !caller ? cache.get(up.name, cacheKey(up)) : null;
        const built = cached
          ? ({
              ok: true,
              target: { name: up.name, url: up.url, headers: {}, timeoutMs: up.timeoutMs },
            } as const)
          : await targetFor(up, caller);
        if (built.refused) {
          reason =
            "This server uses delegated credentials; its tools are listed when a call is made for an operator.";
        } else if (!built.ok) reason = `Header variable not set: ${built.missing.join(", ")}`;
        else {
          try {
            tools = await toolsFor(up, adapterFor(opts.adapters, up.transport), built.target, {});
          } catch {
            tools = null;
          }
        }
      }
      for (const o of up.offered) {
        const tool = tools?.find((t) => t.name === o.tool);
        const judged =
          up.enabled && tools === null
            ? { state: "unreachable" as const, detail: reason }
            : extStateOf(up, tool);
        const schema =
          judged.state === "offered" && tool && isObject(tool.raw)
            ? usableInputSchema(tool.raw.inputSchema)
            : null;
        entries.push({
          server: up.name,
          tool: o.tool,
          effect: o.effect,
          state: judged.state,
          detail: judged.detail,
          description: tool?.description ?? "",
          inputSchema: schema,
        });
      }
    }
    return { entries };
  };

  const callExt = async (req: ExtCallRequest): Promise<ExtCallOutcome> => {
    const reaches = (name: string) =>
      req.callerUpstreams === undefined ||
      req.callerUpstreams.includes("*") ||
      req.callerUpstreams.includes(name);
    const caller = await delegateOf(req.actor);
    const entry = (await extCatalog(caller)).entries.find(
      (e) => e.server === req.server && e.tool === req.tool,
    );
    if (!entry || entry.state !== "offered" || !reaches(req.server)) {
      return {
        ok: false,
        code: entry?.state === "schema-invalid" ? "ext.schema_invalid" : "ext.not_offered",
        message: "That tool is not offered.",
      };
    }
    const reply = await dispatch({
      actor: req.actor,
      reaches,
      upstream: req.server,
      body: {
        jsonrpc: "2.0",
        id: `ext-${req.server}-${req.tool}`,
        method: "tools/call",
        params: { name: req.tool, arguments: req.arguments },
      },
      auditExtra: {
        surface: req.surface,
        operation: extOperationId(req.server, req.tool),
      },
      planId: req.planId ?? null,
    });
    const body = isObject(reply.body) ? reply.body : {};
    if (isObject(body.error)) {
      const data = isObject(body.error.data) ? body.error.data : null;
      const env =
        data && isObject(data.error) ? data.error : isObject(body.error) ? body.error : {};
      const code =
        typeof env.code === "string" ? (env.code as ErrorCode) : "gateway.upstream_error";
      const message = typeof env.message === "string" ? env.message : "The call failed.";
      return { ok: false, code, message };
    }
    if (reply.status !== 200) {
      return { ok: false, code: "gateway.upstream_error", message: "The call failed." };
    }
    const meta = isObject(body.result) && isObject(body.result._meta) ? body.result._meta : null;
    const note = meta?.[GUARD_META_KEY];
    const flagged =
      isObject(note) && note.decision === "flag" && Array.isArray(note.reasons)
        ? ({ decision: "flag", reasons: note.reasons } as GuardNote)
        : undefined;
    return {
      ok: true,
      rendered: renderExtResult(body.result),
      ...(flagged ? { guard: flagged } : {}),
    };
  };

  const ext = { extCatalog: () => extCatalog(), callExt };

  return {
    mode: opts.mode ?? "http",
    upstreams: opts.upstreams,
    ...(opts.bundles ? { bundles: opts.bundles } : {}),
    ...(opts.delegation
      ? { delegationKeys: () => opts.delegation?.publicKeys() ?? Promise.resolve({ keys: [] }) }
      : {}),

    async handle(req) {
      const anonymous: Actor = { kind: "anonymous" };
      if (req.httpMethod !== "POST") {
        return {
          status: 405,
          headers: { ...HEADERS, allow: "POST" },
          body: errorEnvelope("bad-input", "The gateway accepts POST only."),
        };
      }

      const endpoint: GatewayEndpoint =
        req.bundle !== undefined ? { bundle: req.bundle } : { upstream: req.upstream };
      const challenge = (error?: string): string => {
        const params = [
          ...(opts.resources
            ? [`resource_metadata="${opts.resources.metadataUrl(endpoint)}"`]
            : []),
          ...(error ? [error] : []),
        ];
        return params.length > 0 ? `Bearer ${params.join(", ")}` : "Bearer";
      };
      // 1. Who is calling. A session cookie alone is never enough.
      if (req.authorization === undefined && req.hasSessionCookie) {
        const ok = await record(
          anonymous,
          "gateway.request",
          { upstream: req.upstream },
          { argsSha256: sha256(null) },
          "refused",
          "operator session cookies are not accepted on the gateway; use an agent key",
        );
        if (!ok) return auditDown();
        return {
          status: 401,
          headers: { ...HEADERS, "www-authenticate": challenge('error="invalid_request"') },
          body: errorEnvelope(
            "unauthenticated",
            "An agent key is required; session cookies are not accepted.",
          ),
        };
      }
      const auth = await opts.callerAuth.authenticate(
        req.authorization,
        opts.resources ? { resource: opts.resources.resourceUrl(endpoint) } : undefined,
      );
      if (!auth.ok) {
        const ok = await record(
          anonymous,
          "gateway.request",
          { upstream: req.upstream },
          { argsSha256: sha256(null) },
          "refused",
          auth.reason === "missing" ? "no agent key" : "agent key invalid or revoked",
        );
        if (!ok) return auditDown();
        return envelopeReply("unauthenticated", {
          "www-authenticate":
            auth.reason === "missing" ? challenge() : challenge('error="invalid_token"'),
        });
      }
      const caller = auth.caller;
      return dispatch({
        actor: { kind: "agent", keyId: caller.id },
        reaches: (name) => callerReaches(caller, name),
        ...(caller.subject !== undefined ? { subject: caller.subject } : {}),
        upstream: req.bundle !== undefined ? "" : req.upstream,
        ...(req.bundle !== undefined
          ? { bundle: req.bundle, auditExtra: { bundle: req.bundle } }
          : {}),
        body: req.body,
        decide: true,
        headers: {
          ...(req.mcpMethod !== undefined ? { mcpMethod: req.mcpMethod } : {}),
          ...(req.mcpName !== undefined ? { mcpName: req.mcpName } : {}),
          ...(req.traceparent !== undefined ? { traceparent: req.traceparent } : {}),
          ...(req.tracestate !== undefined ? { tracestate: req.tracestate } : {}),
        },
        ...(req.bodyInvalid ? { bodyInvalid: true } : {}),
        ...(req.sessionId ? { sessionId: req.sessionId } : {}),
        ...(req.protocolVersion ? { protocolVersion: req.protocolVersion } : {}),
      });
    },

    ...ext,
  };
};
