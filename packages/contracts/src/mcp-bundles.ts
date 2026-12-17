// Gateway tool bundles, hooks and the audit extras (spec 178, ADR-0127, ADR-0133). A bundle is a
// named set of gateway tools served as its own MCP endpoint, `/mcp/gateway/bundle/<name>`. Like an
// upstream it is defined in the baseline file and overridden by app records (ADR-0043). Hooks are
// file-only. A header value or a key is only ever NAMED here (an environment variable), never held.
import { z } from "zod";
import { delegationAuditSchema } from "./delegation.js";
import {
  gatewayLimitsSchema,
  limitStatusSchema,
  mcpUpstreamNameSchema,
  mcpUpstreamSourceSchema,
  upstreamHeaderSchema,
} from "./mcp-gateway.js";

/** The path prefix of a bundle's endpoint. */
export const BUNDLE_PATH_PREFIX = "/mcp/gateway/bundle";

/** The bundle's name: the same slug as an upstream's. */
export const mcpBundleNameSchema = mcpUpstreamNameSchema;

/** The separator between upstream and tool in a bundle's qualified tool name. */
export const BUNDLE_TOOL_SEPARATOR = "__";
/** The one tool every endpoint offers when tool search is on (spec 178 D2). */
export const SEARCH_TOOL_NAME = "gateway__search_tools";
export const SEARCH_LIMIT_MAX = 10;
export const SEARCH_QUERY_MAX = 500;

/** `<upstream>__<tool>`: the name a bundle shows for a tool. */
export const qualifiedToolName = (upstream: string, tool: string): string =>
  `${upstream}${BUNDLE_TOOL_SEPARATOR}${tool}`;

/** Splits a qualified name; null when it has no separator or its upstream is not a slug. */
export const splitQualifiedToolName = (
  name: string,
): { readonly upstream: string; readonly tool: string } | null => {
  const at = name.indexOf(BUNDLE_TOOL_SEPARATOR);
  if (at <= 0) return null;
  const upstream = name.slice(0, at);
  const tool = name.slice(at + BUNDLE_TOOL_SEPARATOR.length);
  if (tool === "" || !mcpUpstreamNameSchema.safeParse(upstream).success) return null;
  return { upstream, tool };
};

/** `ext.<upstream>.<tool>`, the tool part may end in `*` as a prefix glob (D1). */
const BUNDLE_TOOL_PATTERN = /^ext\.([a-z0-9][a-z0-9-]{0,39})\.(\S+)$/;
export const bundleToolSchema = z
  .string()
  .min(1)
  .max(200)
  .refine((s) => {
    const m = BUNDLE_TOOL_PATTERN.exec(s);
    if (!m) return false;
    const tool = m[2] ?? "";
    const body = tool.endsWith("*") ? tool.slice(0, -1) : tool;
    return !body.includes("*") && (body !== "" || tool === "*");
  }, "must be ext.<upstream>.<tool>, optionally ending in * (for example ext.demo.*)");

/** The upstream a bundle tool id names; null when the id is malformed. */
export const bundleToolUpstream = (id: string): string | null =>
  BUNDLE_TOOL_PATTERN.exec(id)?.[1] ?? null;

/** True when `ext.<upstream>.<tool>` matches one of the bundle's ids or prefix globs. */
export const bundleMatches = (
  tools: readonly string[],
  upstream: string,
  tool: string,
): boolean => {
  const id = `ext.${upstream}.${tool}`;
  return tools.some((t) => (t.endsWith("*") ? id.startsWith(t.slice(0, -1)) : t === id));
};

export const mcpBundleFieldsSchema = z
  .object({
    description: z.string().max(500).optional(),
    tools: z.array(bundleToolSchema).min(1).max(200).optional(),
    enabled: z.boolean().optional(),
    /** `tools/list` returns only the search tool; tools are called by qualified name (D2). */
    searchOnly: z.boolean().optional(),
    limits: gatewayLimitsSchema.optional(),
  })
  .strict();
export type McpBundleFields = z.infer<typeof mcpBundleFieldsSchema>;

/** One entry of the file's `bundles:` list: a name and the tools it serves. */
export const mcpBundleFileEntrySchema = mcpBundleFieldsSchema
  .extend({ name: mcpBundleNameSchema, tools: z.array(bundleToolSchema).min(1).max(200) })
  .strict();
export type McpBundleFileEntry = z.infer<typeof mcpBundleFileEntrySchema>;

/** `PUT /api/mcp-bundles/:name`: the fields and the version the editor saw (null = create). */
export const mcpBundlePutRequestSchema = mcpBundleFieldsSchema.extend({
  expectedVersion: z.number().int().min(1).nullable(),
});
export type McpBundlePutRequest = z.infer<typeof mcpBundlePutRequestSchema>;

export const mcpBundleVersionRequestSchema = z
  .object({ expectedVersion: z.number().int().min(1).nullable().optional() })
  .strict();
export type McpBundleVersionRequest = z.infer<typeof mcpBundleVersionRequestSchema>;

const sourceOrNull = mcpUpstreamSourceSchema.nullable();
export const mcpBundleSourcesSchema = z
  .object({
    description: sourceOrNull,
    tools: sourceOrNull,
    enabled: sourceOrNull,
    searchOnly: sourceOrNull,
    limits: sourceOrNull,
  })
  .strict();
export type McpBundleSources = z.infer<typeof mcpBundleSourcesSchema>;

export const mcpBundleViewSchema = z
  .object({
    name: z.string(),
    origin: mcpUpstreamSourceSchema,
    version: z.number().int().min(1).nullable(),
    enabled: z.boolean(),
    description: z.string(),
    tools: z.array(z.string()),
    searchOnly: z.boolean(),
    /** The upstreams the tool ids name that are not set up (a start-up problem for the file). */
    unknownUpstreams: z.array(z.string()),
    sources: mcpBundleSourcesSchema,
    /** The limits in force now with the bucket's fill; read-only. */
    limits: limitStatusSchema,
    /** `/mcp/gateway/bundle/<name>` */
    path: z.string(),
    overrides: mcpBundleFieldsSchema,
  })
  .strict();
export type McpBundleView = z.infer<typeof mcpBundleViewSchema>;

export const mcpBundleListSchema = z
  .object({ bundles: z.array(mcpBundleViewSchema), searchEnabled: z.boolean() })
  .strict();
export type McpBundleList = z.infer<typeof mcpBundleListSchema>;

export const mcpBundleResetResultSchema = z
  .object({
    name: z.string(),
    removed: mcpBundleFieldsSchema,
    bundle: mcpBundleViewSchema.nullable(),
  })
  .strict();
export type McpBundleResetResult = z.infer<typeof mcpBundleResetResultSchema>;

// ---- hooks (D3) --------------------------------------------------------------------------------

export const HOOK_STAGES = ["request", "response"] as const;
export const hookStageSchema = z.enum(HOOK_STAGES);
export type HookStage = z.infer<typeof hookStageSchema>;

export const HOOK_ADAPTERS = ["fake", "header-inject", "deny-args", "http"] as const;
export const hookAdapterSchema = z.enum(HOOK_ADAPTERS);
export type HookAdapter = z.infer<typeof hookAdapterSchema>;

export const hookIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "must be a lower-case slug of 1 to 40 characters");

const hookScope = {
  id: hookIdSchema,
  stage: hookStageSchema,
  /** Run only for these upstreams / bundles; absent: every one. */
  upstreams: z.array(mcpUpstreamNameSchema).max(50).optional(),
  bundles: z.array(mcpUpstreamNameSchema).max(50).optional(),
};

/** A regex a deny-args rule uses: bounded length and it must compile. */
const patternSchema = z
  .string()
  .min(1)
  .max(200)
  .refine((s) => {
    try {
      new RegExp(s);
      return true;
    } catch {
      return false;
    }
  }, "must be a valid regular expression");

export const denyArgsRuleSchema = z
  .object({
    /** An RFC 6901 JSON pointer into the call's `arguments`; "" is the whole object. */
    pointer: z
      .string()
      .max(200)
      .regex(/^(\/[^/]*)*$/, "must be a JSON pointer such as /path"),
    pattern: patternSchema,
  })
  .strict();
export type DenyArgsRule = z.infer<typeof denyArgsRuleSchema>;

export const HOOK_HTTP_TIMEOUT_MAX_MS = 30_000;
export const hookFileEntrySchema = z.discriminatedUnion("adapter", [
  z
    .object({
      ...hookScope,
      adapter: z.literal("fake"),
      /** What the fake does: continue (default) or refuse. */
      action: z.enum(["continue", "refuse"]).default("continue"),
      message: z.string().max(200).optional(),
    })
    .strict(),
  z
    .object({
      ...hookScope,
      adapter: z.literal("header-inject"),
      headers: z.array(upstreamHeaderSchema).min(1).max(20),
    })
    .strict(),
  z
    .object({
      ...hookScope,
      adapter: z.literal("deny-args"),
      rules: z.array(denyArgsRuleSchema).min(1).max(50),
    })
    .strict(),
  z
    .object({
      ...hookScope,
      adapter: z.literal("http"),
      url: z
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
        }, "must be an http or https URL"),
      timeoutMs: z.number().int().min(100).max(HOOK_HTTP_TIMEOUT_MAX_MS).default(3000),
      failMode: z.enum(["refuse", "continue"]).default("refuse"),
      /** Headers for the webhook call (a secret by env-var name). */
      headers: z.array(upstreamHeaderSchema).max(10).optional(),
    })
    .strict(),
]);
export type HookFileEntry = z.infer<typeof hookFileEntrySchema>;

/** The hook adapters that act on a request only (they need no reply to screen). */
export const REQUEST_ONLY_HOOK_ADAPTERS: readonly HookAdapter[] = ["header-inject", "deny-args"];

// ---- search config and audit extras (D2, D5) ---------------------------------------------------

export const TOOL_SEARCH_ADAPTERS = ["lexical", "embeddings", "fake"] as const;
export const toolSearchAdapterSchema = z.enum(TOOL_SEARCH_ADAPTERS);
export type ToolSearchAdapterName = z.infer<typeof toolSearchAdapterSchema>;

/**
 * What the relay adds to a gateway audit entry's target (D5). Nothing here holds a header value, a
 * key, a message body or the text of a search query: only its length.
 */
export const gatewayAuditExtraSchema = z
  .object({
    /** The bundle a call came through. */
    bundle: z.string().optional(),
    /** The ids of hooks that replaced or refused, comma separated. */
    hooks: z.string().optional(),
    /** The bucket that refused a call: `caller`, `upstream`, `bundle-caller` or `bundle`. */
    limitBucket: z.enum(["caller", "upstream", "bundle-caller", "bundle"]).optional(),
    searchAdapter: toolSearchAdapterSchema.optional(),
    searchQueryLength: z.number().int().min(0).optional(),
    /** The delegated credential the call carried (spec 180 D9): ids and times, never a token. */
    delegation: delegationAuditSchema.optional(),
  })
  .strict();
export type GatewayAuditExtra = z.infer<typeof gatewayAuditExtraSchema>;
