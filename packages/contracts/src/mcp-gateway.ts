// MCP auth gateway on the wire (spec 077, ADR-0070): the upstream settings the app edits over a
// deployment file (ADR-0043), their views, the Check result, and the file's own schema. A header
// value is only ever NAMED here (an environment variable), never held: nothing in this file has a
// field that could carry one.
import { z } from "zod";
import { hostKeyNameSchema, hostKeyRefKindSchema } from "./host-access.js";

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

/** How long the gateway keeps an upstream's `tools/list` to decide on calls (D5). */
export const TOOL_CACHE_TTL_MS = 60_000;

/** JSON-RPC error codes the gateway answers with. -32601 is the standard "method not found". */
export const GATEWAY_RPC_CODES = {
  invalidRequest: -32600,
  methodNotFound: -32601,
  denied: -32001,
  upstream: -32002,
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
const timeoutSchema = z.number().int().min(MIN_UPSTREAM_TIMEOUT_MS).max(MAX_UPSTREAM_TIMEOUT_MS);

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
  })
  .strict();
export type McpUpstreamCheckResult = z.infer<typeof mcpUpstreamCheckResultSchema>;

export const mcpUpstreamLastCheckSchema = z
  .object({ result: checkResultWordSchema, at: z.string(), detail: z.string().nullable() })
  .strict();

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
    sources: mcpUpstreamSourcesSchema,
    status: mcpUpstreamStatusSchema,
    /** Tools seen by the last Check or relayed `tools/list`; null before either. */
    toolCount: z.number().int().nullable(),
    lastCheck: mcpUpstreamLastCheckSchema.nullable(),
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
