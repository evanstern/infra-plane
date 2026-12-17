// MCP auth gateway on the wire (spec 077, ADR-0070): the upstream settings the app edits over a
// deployment file (ADR-0043), their views, the Check result, and the file's own schema. A header
// value is only ever NAMED here (an environment variable), never held: nothing in this file has a
// field that could carry one.
import { z } from "zod";
import { actorSchema } from "./actor.js";
import { upstreamDelegationSchema } from "./delegation.js";
import { errorCodeSchema } from "./errors.js";
import { guardNoteSchema } from "./guard.js";
import { hostKeyNameSchema, hostKeyRefKindSchema } from "./host-access.js";
import { mcpUpstreamEraSchema } from "./mcp-protocol.js";

/** Lower case slug: the upstream's name, and the last segment of `/mcp/gateway/:upstream`. */
export const MCP_UPSTREAM_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const mcpUpstreamNameSchema = z
  .string()
  .regex(
    MCP_UPSTREAM_NAME_PATTERN,
    "must be a lower-case slug of 1 to 40 characters (a-z, 0-9, -)",
  );

/** What an agent key's `upstreams` may hold besides names. */
export const GATEWAY_ALL_UPSTREAMS = "*";

/** Tool policy per upstream (D5). */
export const TOOL_POLICIES = ["readOnly", "allowList", "all"] as const;
export const toolPolicySchema = z.enum(TOOL_POLICIES);
export type ToolPolicy = z.infer<typeof toolPolicySchema>;
export const DEFAULT_TOOL_POLICY: ToolPolicy = "allowList";

/** The only transport today. The field is an open slug so a later adapter needs no schema change. */
export const DEFAULT_UPSTREAM_TRANSPORT = "http";
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 15_000;
export const MIN_UPSTREAM_TIMEOUT_MS = 100;
export const MAX_UPSTREAM_TIMEOUT_MS = 120_000;

/** The JSON-RPC methods the gateway relays (D6). Anything else is refused with -32601. */
export const GATEWAY_METHODS = [
  "initialize",
  "notifications/initialized",
  "ping",
  "tools/list",
  "tools/call",
  "resources/list",
  "resources/read",
  "prompts/list",
  "prompts/get",
] as const;
export type GatewayMethod = (typeof GATEWAY_METHODS)[number];
export const isGatewayMethod = (m: unknown): m is GatewayMethod =>
  typeof m === "string" && (GATEWAY_METHODS as readonly string[]).includes(m);

/**
 * The methods relayed to a 2026-07-28 caller (spec 175 D4). `ping` and `initialize` are gone from
 * that revision; `subscriptions/listen` is not relayed; the task methods need the upstream to
 * advertise the Tasks extension.
 */
export const GATEWAY_MODERN_METHODS = [
  "server/discover",
  "tools/list",
  "tools/call",
  "tasks/get",
  "tasks/update",
] as const;
export type GatewayModernMethod = (typeof GATEWAY_MODERN_METHODS)[number];
export const isGatewayModernMethod = (m: unknown): m is GatewayModernMethod =>
  typeof m === "string" && (GATEWAY_MODERN_METHODS as readonly string[]).includes(m);

/** How long the gateway keeps an upstream's `tools/list` to decide on calls (D5). */
export const TOOL_CACHE_TTL_MS = 60_000;

/** JSON-RPC error codes the gateway answers with. -32601 is the standard "method not found". */
export const GATEWAY_RPC_CODES = {
  invalidRequest: -32600,
  methodNotFound: -32601,
  denied: -32001,
  upstream: -32002,
  /** A call over its rate limit (spec 178 D4); the HTTP status is 429. */
  rateLimited: -32003,
  /** The standard "invalid params": a bundle call outside the bundle (spec 178 D1). */
  invalidParams: -32602,
} as const;

const urlSchema = z
  .string()
  .min(1)
  .max(2048)
  .refine((s) => {
    try {
      const u = new URL(s);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch {
      return false;
    }
  }, "must be an http or https URL");

const transportSchema = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[a-z][a-z0-9-]*$/, "must be a lower-case word");

/** An HTTP header name (a token). */
export const headerNameSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9][A-Za-z0-9-]*$/, "must be a header name such as Authorization");

/** A header whose value comes from an environment variable named here, never held (D3, FR-5). */
export const upstreamHeaderSchema = z
  .object({
    name: headerNameSchema,
    valueRef: z.object({ kind: hostKeyRefKindSchema, name: hostKeyNameSchema }).strict(),
  })
  .strict();
export type UpstreamHeader = z.infer<typeof upstreamHeaderSchema>;

const allowToolsSchema = z.array(z.string().min(1).max(128)).max(200);

/**
 * Pass-through tools (spec 078, ADR-0071). An upstream tool is offered to the assistant and to
 * agents as `ext.<server>.<tool>` only when the operator turns it on; its effect class is the
 * operator's, never the server's own `readOnlyHint` (D2).
 */
export const EXT_EFFECTS = ["change", "read"] as const;
export const extEffectSchema = z.enum(EXT_EFFECTS);
export type ExtEffect = z.infer<typeof extEffectSchema>;
export const DEFAULT_EXT_EFFECT: ExtEffect = "change";

export const extOfferedSchema = z
  .object({ tool: z.string().min(1).max(128), effect: extEffectSchema })
  .strict();
export type ExtOffered = z.infer<typeof extOfferedSchema>;
const offeredSchema = z.array(extOfferedSchema).max(200);

/** The operation id of a pass-through tool: `ext.<server>.<tool>` (D1). */
export const EXT_PREFIX = "ext.";
export const extOperationId = (server: string, tool: string): string =>
  `${EXT_PREFIX}${server}.${tool}`;
/** The MCP tool name (MCP names cannot hold dots): `ext_<server>_<tool>`. */
export const extMcpName = (server: string, tool: string): string => `ext_${server}_${tool}`;
export const isExtOperationId = (id: string): boolean => id.startsWith(EXT_PREFIX);

/** Largest table a pass-through result renders as, and the longest text (D6). */
export const EXT_TABLE_MAX_ROWS = 200;
export const EXT_TEXT_MAX_BYTES = 32 * 1024;

/**
 * Why an offered tool is, or is not, in the tool set right now (D2, D7). `offered` is the only
 * state that puts the tool in a set.
 */
export const EXT_TOOL_STATES = [
  "offered",
  "not-allowed",
  "missing",
  "schema-invalid",
  "disabled",
  "unreachable",
] as const;
export const extToolStateSchema = z.enum(EXT_TOOL_STATES);
export type ExtToolState = z.infer<typeof extToolStateSchema>;

/** A tool-set entry for the `ext` namespace: `ext:*` (every server) or `ext:<server>` (D3). */
export const EXT_ENTRY_PATTERN = /^ext:(\*|[a-z0-9][a-z0-9-]{0,39})$/;
export const isExtEntry = (entry: string): boolean => EXT_ENTRY_PATTERN.test(entry);
const timeoutSchema = z.number().int().min(MIN_UPSTREAM_TIMEOUT_MS).max(MAX_UPSTREAM_TIMEOUT_MS);

/**
 * A token bucket (spec 178 D4): `rate` calls per minute refill it, `burst` is its size. Counted
 * per gateway process, in memory.
 */
export const GATEWAY_RATE_MAX = 100_000;
export const rateLimitSchema = z
  .object({
    rate: z.number().int().min(1).max(GATEWAY_RATE_MAX),
    burst: z.number().int().min(1).max(GATEWAY_RATE_MAX),
  })
  .strict();
export type RateLimit = z.infer<typeof rateLimitSchema>;

/** Limits of one upstream or bundle: per caller, and across every caller. */
export const gatewayLimitsSchema = z
  .object({ perCaller: rateLimitSchema.optional(), perUpstream: rateLimitSchema.optional() })
  .strict();
export type GatewayLimits = z.infer<typeof gatewayLimitsSchema>;

/** The limits an upstream or bundle works under now, with where each came from and the fill. */
export const limitStatusSchema = z
  .object({
    perCaller: rateLimitSchema.extend({ source: z.enum(["own", "default"]) }).nullable(),
    perUpstream: rateLimitSchema
      .extend({ source: z.enum(["own", "default"]), available: z.number().min(0) })
      .nullable(),
  })
  .strict();
export type LimitStatus = z.infer<typeof limitStatusSchema>;

/**
 * The fields an app record may set. Every one is optional: for a server the file defines the app
 * overrides only the fields it names; for a new server the effective result needs a URL.
 */
export const mcpUpstreamFieldsSchema = z
  .object({
    url: urlSchema.optional(),
    transport: transportSchema.optional(),
    enabled: z.boolean().optional(),
    description: z.string().max(500).optional(),
    headers: z.array(upstreamHeaderSchema).max(20).optional(),
    timeoutMs: timeoutSchema.optional(),
    policy: toolPolicySchema.optional(),
    allowTools: allowToolsSchema.optional(),
    /** Tools offered to the assistant and to agents as `ext.<server>.<tool>` (spec 078 D8). */
    offered: offeredSchema.optional(),
    /** Rate limits (spec 178 D4). */
    limits: gatewayLimitsSchema.optional(),
    /** Delegated credentials (spec 180 D4): absent = the configured header, as before. */
    delegation: upstreamDelegationSchema.optional(),
  })
  .strict();
export type McpUpstreamFields = z.infer<typeof mcpUpstreamFieldsSchema>;

/** One entry of `IP_MCP_UPSTREAMS_FILE`: a name and the same fields (`url` is required). */
export const mcpUpstreamFileEntrySchema = mcpUpstreamFieldsSchema
  .extend({ name: mcpUpstreamNameSchema, url: urlSchema })
  .strict();
export type McpUpstreamFileEntry = z.infer<typeof mcpUpstreamFileEntrySchema>;

/** The file: a bare list, or `{ upstreams: [...] }`. */
export const mcpUpstreamsFileSchema = z.union([
  z.array(mcpUpstreamFileEntrySchema),
  z.object({ upstreams: z.array(mcpUpstreamFileEntrySchema) }).strict(),
]);
// The file's `bundles:` and `hooks:` lists are in `mcp-bundles.ts` (spec 178).

/** `PUT /api/mcp-upstreams/:name`: the fields and the version the editor saw (null = create). */
export const mcpUpstreamPutRequestSchema = mcpUpstreamFieldsSchema.extend({
  expectedVersion: z.number().int().min(1).nullable(),
});
export type McpUpstreamPutRequest = z.infer<typeof mcpUpstreamPutRequestSchema>;

export const mcpUpstreamVersionRequestSchema = z
  .object({ expectedVersion: z.number().int().min(1).nullable().optional() })
  .strict();
export type McpUpstreamVersionRequest = z.infer<typeof mcpUpstreamVersionRequestSchema>;

export const MCP_UPSTREAM_SOURCES = ["file", "app"] as const;
export const mcpUpstreamSourceSchema = z.enum(MCP_UPSTREAM_SOURCES);
export type McpUpstreamSource = z.infer<typeof mcpUpstreamSourceSchema>;

const sourceOrNull = mcpUpstreamSourceSchema.nullable();
export const mcpUpstreamSourcesSchema = z
  .object({
    url: sourceOrNull,
    transport: sourceOrNull,
    enabled: sourceOrNull,
    description: sourceOrNull,
    headers: sourceOrNull,
    timeoutMs: sourceOrNull,
    policy: sourceOrNull,
    allowTools: sourceOrNull,
    offered: sourceOrNull,
    limits: sourceOrNull,
    delegation: sourceOrNull,
  })
  .strict();
export type McpUpstreamSources = z.infer<typeof mcpUpstreamSourcesSchema>;

/** `ok`, `disabled`, or `header-missing:<NAME>` (a header's variable is not set). */
export const MCP_UPSTREAM_STATUS_PATTERN = /^(ok|disabled|header-missing:.+)$/;
export const mcpUpstreamStatusSchema = z.string().regex(MCP_UPSTREAM_STATUS_PATTERN);

export const upstreamHeaderViewSchema = z
  .object({
    name: z.string(),
    valueRef: z.object({ kind: hostKeyRefKindSchema, name: z.string() }).strict(),
    /** Whether the variable is set right now; its value is never shown. */
    status: z.enum(["set", "missing"]),
  })
  .strict();
export type UpstreamHeaderView = z.infer<typeof upstreamHeaderViewSchema>;

export const CHECK_RESULTS = [
  "ok",
  "disabled",
  "header-missing",
  "unreachable",
  "timeout",
  "error",
] as const;
export const checkResultWordSchema = z.enum(CHECK_RESULTS);

export const TOOL_ALLOW_REASONS = [
  "read-only",
  "allow-list",
  "all",
  "not-read-only",
  "not-in-allow-list",
] as const;

export const checkedToolSchema = z
  .object({
    name: z.string(),
    description: z.string().nullable(),
    /** The tool's `readOnlyHint`; null when the upstream did not say. */
    readOnlyHint: z.boolean().nullable(),
    annotations: z.record(z.string(), z.unknown()),
    allowed: z.boolean(),
    reason: z.enum(TOOL_ALLOW_REASONS),
    /** The operator's offer for this tool (spec 078), with its state now; null when not offered. */
    offer: z.object({ effect: extEffectSchema, state: extToolStateSchema }).strict().nullable(),
  })
  .strict();
export type CheckedTool = z.infer<typeof checkedToolSchema>;

/** The result of `POST /api/mcp-upstreams/:name/check`: `initialize` then `tools/list`. */
export const mcpUpstreamCheckResultSchema = z
  .object({
    name: z.string(),
    result: checkResultWordSchema,
    /** A safe sentence for a failure; null on success. */
    detail: z.string().nullable(),
    at: z.string(),
    /** Variable names (never values) a header needs that are not set. */
    missingHeaders: z.array(z.string()),
    tools: z.array(checkedToolSchema),
    /** Offered tools the upstream no longer lists (spec 078 edge case): "missing upstream". */
    missingOffered: z.array(z.string()).default([]),
  })
  .strict();
export type McpUpstreamCheckResult = z.infer<typeof mcpUpstreamCheckResultSchema>;

export const mcpUpstreamLastCheckSchema = z
  .object({ result: checkResultWordSchema, at: z.string(), detail: z.string().nullable() })
  .strict();

/** The protocol era an upstream was last found to speak (spec 175 D9). */
export const mcpUpstreamProtocolEraSchema = z
  .object({ era: mcpUpstreamEraSchema, checkedAt: z.string(), tasks: z.boolean() })
  .strict();
export type McpUpstreamProtocolEra = z.infer<typeof mcpUpstreamProtocolEraSchema>;

export const mcpUpstreamViewSchema = z
  .object({
    name: z.string(),
    /** Where the server is defined: the file, or only the app. */
    origin: mcpUpstreamSourceSchema,
    /** The app record's version; null when the app holds no record. */
    version: z.number().int().min(1).nullable(),
    url: z.string().nullable(),
    transport: z.string(),
    enabled: z.boolean(),
    description: z.string(),
    headers: z.array(upstreamHeaderViewSchema),
    timeoutMs: z.number().int(),
    policy: toolPolicySchema,
    allowTools: z.array(z.string()),
    /** The tools offered as `ext.<name>.<tool>`, each with the operator's effect class. */
    offered: z.array(extOfferedSchema),
    sources: mcpUpstreamSourcesSchema,
    status: mcpUpstreamStatusSchema,
    /** Tools seen by the last Check or relayed `tools/list`; null before either. */
    toolCount: z.number().int().nullable(),
    lastCheck: mcpUpstreamLastCheckSchema.nullable(),
    /** The era the last `server/discover` probe found; null before the first probe. */
    protocolEra: mcpUpstreamProtocolEraSchema.nullable(),
    /** The limits in force now with the bucket's fill (spec 178 D4); read-only. */
    limits: limitStatusSchema,
    /** The delegation the upstream is configured for (spec 180); null = its own credential. */
    delegation: upstreamDelegationSchema.nullable(),
    /** The fields the app record sets: what "reset" would drop. */
    overrides: mcpUpstreamFieldsSchema,
  })
  .strict();
export type McpUpstreamView = z.infer<typeof mcpUpstreamViewSchema>;

export const mcpUpstreamListSchema = z
  .object({
    /** `fake` is the demo: the in-process demo server; `http` is Streamable HTTP. */
    mode: z.enum(["http", "fake"]),
    readOnly: z.boolean(),
    note: z.string().nullable(),
    upstreams: z.array(mcpUpstreamViewSchema),
  })
  .strict();
export type McpUpstreamList = z.infer<typeof mcpUpstreamListSchema>;

/** `DELETE /api/mcp-upstreams/:name`: what the reset dropped, and the server as it is now. */
export const mcpUpstreamResetResultSchema = z
  .object({
    name: z.string(),
    removed: mcpUpstreamFieldsSchema,
    /** Null when the server is gone (an app-only server). */
    upstream: mcpUpstreamViewSchema.nullable(),
  })
  .strict();
export type McpUpstreamResetResult = z.infer<typeof mcpUpstreamResetResultSchema>;

// ---- the `ext` plan family (spec 078 D5) -------------------------------------------------------

/** The plan action of a `change` pass-through tool: it runs only after approval (D5). */
export const EXT_PLAN_ACTIONS = ["ext.call"] as const;
export const isExtPlanAction = (action: string): boolean =>
  (EXT_PLAN_ACTIONS as readonly string[]).includes(action);

/** Which surface asked for a pass-through call; the gateway's audit entry names it (D4). */
export const EXT_SURFACES = ["assistant", "mcp"] as const;
export const extSurfaceSchema = z.enum(EXT_SURFACES);
export type ExtSurface = z.infer<typeof extSurfaceSchema>;

/** `params` of an `ext.call` plan: the server, the tool and the arguments, as the model sent them. */
export const extCallParamsSchema = z
  .object({
    server: mcpUpstreamNameSchema,
    tool: z.string().min(1).max(128),
    arguments: z.record(z.string(), z.unknown()),
    surface: extSurfaceSchema,
  })
  .strict();
export type ExtCallParams = z.infer<typeof extCallParamsSchema>;

/** The plan target of `ext.call`: one tool of one server. `name` is its operation id. */
export const extPlanTargetSchema = z.object({
  kind: z.literal("ext"),
  server: z.string(),
  tool: z.string(),
  name: z.string(),
  vmid: z.null(),
});
export type ExtPlanTarget = z.infer<typeof extPlanTargetSchema>;

/**
 * The fingerprint of an `ext.call` plan: a hash of the arguments, whether the tool is still
 * offered as a `change` tool, and the per-target counter. Drift on any refuses apply.
 */
export const extFingerprintSchema = z.object({
  server: z.string(),
  tool: z.string(),
  argsSha256: z.string(),
  offered: z.boolean(),
  targetCounter: z.number(),
});
export type ExtFingerprint = z.infer<typeof extFingerprintSchema>;

// ---- the pass-through catalog and call, shared by the app and the gateway (spec 171 D3) --------

/** A scalar cell; the same union as `scalarSchema` (display.ts, which imports this file's family). */
const cellSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

/** One configured offer with where it stands right now (spec 078 D2, D7). */
export const extToolEntrySchema = z.object({
  server: z.string(),
  tool: z.string(),
  effect: extEffectSchema,
  state: extToolStateSchema,
  detail: z.string().nullable(),
  description: z.string(),
  /** The usable input schema; null unless `state` is `offered`. */
  inputSchema: z.record(z.string(), z.unknown()).nullable(),
});
export type ExtToolEntry = z.infer<typeof extToolEntrySchema>;

export const extCatalogSchema = z.object({ entries: z.array(extToolEntrySchema) });
export type ExtCatalog = z.infer<typeof extCatalogSchema>;

/** A pass-through result as it is rendered and handed to the model (spec 078 D6): a table or text. */
export const extRenderedSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("table"),
    columns: z.array(z.string()),
    rows: z.array(z.record(z.string(), cellSchema)),
    notice: z.string().nullable(),
    isError: z.boolean(),
  }),
  z.object({
    kind: z.literal("text"),
    text: z.string(),
    truncated: z.boolean(),
    notice: z.string().nullable(),
    isError: z.boolean(),
  }),
]);
export type ExtRendered = z.infer<typeof extRenderedSchema>;

/** One pass-through call (spec 078): who asks, through which surface, and what for. */
export const extCallRequestSchema = z.object({
  actor: actorSchema,
  surface: extSurfaceSchema,
  server: z.string().min(1),
  tool: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()),
  /** The key's reachable servers, for an agent on /mcp; absent for the operator's assistant. */
  callerUpstreams: z.array(z.string()).optional(),
  planId: z.string().nullable().optional(),
});
export type ExtCallRequest = z.infer<typeof extCallRequestSchema>;

export const extCallOutcomeSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    rendered: extRenderedSchema,
    /** Set when the guard flagged the result (spec 173 D6): the caller raises the turn's taint. */
    guard: guardNoteSchema.optional(),
  }),
  z.object({ ok: z.literal(false), code: errorCodeSchema, message: z.string() }),
]);
export type ExtCallOutcome = z.infer<typeof extCallOutcomeSchema>;
