// MCP protocol revision 2026-07-28 on the wire (spec 175, ADR-0127 decision 8): the per-request
// `_meta` keys, the result discriminator, the `server/discover` result, the error codes the
// revision allocates, and the one helper that tells a 2026-era request from a 2025-era one. Both
// eras are served on the same URLs; a request is judged by itself, never by a session. Pure: no
// I/O, so the server, the gateway and the upstream probe share one reading of the revision.
import { z } from "zod";

/** The revision this build speaks as a modern (stateless, per-request `_meta`) protocol. */
export const MCP_PROTOCOL_2026 = "2026-07-28";
/** Modern versions served; the first is the newest. */
export const MCP_MODERN_VERSIONS: readonly string[] = [MCP_PROTOCOL_2026];
/** Legacy (`initialize` handshake) versions known to this build, newest first. */
export const MCP_LEGACY_VERSIONS: readonly string[] = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
];

/** The reserved `_meta` keys of the revision. */
export const MCP_META = {
  protocolVersion: "io.modelcontextprotocol/protocolVersion",
  clientCapabilities: "io.modelcontextprotocol/clientCapabilities",
  clientInfo: "io.modelcontextprotocol/clientInfo",
  serverInfo: "io.modelcontextprotocol/serverInfo",
  logLevel: "io.modelcontextprotocol/logLevel",
  traceparent: "traceparent",
  tracestate: "tracestate",
} as const;

/** The Tasks extension's identifier (capabilities `extensions` key). */
export const MCP_TASKS_EXTENSION = "io.modelcontextprotocol/tasks";

/** JSON-RPC codes the revision allocates (-32020 to -32099 belong to the specification). */
export const MCP_RPC_CODES = {
  headerMismatch: -32020,
  missingRequiredClientCapability: -32021,
  unsupportedProtocolVersion: -32022,
  methodNotFound: -32601,
  invalidParams: -32602,
} as const;

/** `complete` is an ordinary result, `input_required` an MRTR interim, `task` a task handle. */
export const MCP_RESULT_TYPES = ["complete", "input_required", "task"] as const;
export const mcpResultTypeSchema = z.enum(MCP_RESULT_TYPES);
export type McpResultType = z.infer<typeof mcpResultTypeSchema>;

export const MCP_CACHE_SCOPES = ["public", "private"] as const;
export const mcpCacheScopeSchema = z.enum(MCP_CACHE_SCOPES);
export type McpCacheScope = z.infer<typeof mcpCacheScopeSchema>;

/** The result of `server/discover` (SEP-2575): versions, capabilities, identity, cache hints. */
export const mcpDiscoverResultSchema = z
  .object({
    resultType: z.literal("complete"),
    supportedVersions: z.array(z.string()).min(1),
    capabilities: z.record(z.string(), z.unknown()),
    instructions: z.string().optional(),
    ttlMs: z.number().int().min(0),
    cacheScope: mcpCacheScopeSchema,
    _meta: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();
export type McpDiscoverResult = z.infer<typeof mcpDiscoverResultSchema>;

/** The `data` of an `UnsupportedProtocolVersionError` (-32022). */
export const mcpUnsupportedVersionDataSchema = z.object({
  supported: z.array(z.string()),
  requested: z.string().optional(),
});
export type McpUnsupportedVersionData = z.infer<typeof mcpUnsupportedVersionDataSchema>;

/** An `input_required` result: at least one of `inputRequests` and `requestState`. */
export const mcpInputRequiredResultSchema = z
  .object({
    resultType: z.literal("input_required"),
    inputRequests: z.record(z.string(), z.unknown()).optional(),
    requestState: z.string().optional(),
  })
  .passthrough()
  .refine((r) => r.inputRequests !== undefined || r.requestState !== undefined, {
    message: "an input_required result needs inputRequests or requestState",
  });
export type McpInputRequiredResult = z.infer<typeof mcpInputRequiredResultSchema>;

/** The handle a task-creating result carries (`resultType: "task"`, the Task fields flat). */
export const mcpTaskHandleSchema = z
  .object({
    resultType: z.literal("task"),
    taskId: z.string().min(1),
    status: z.string(),
    ttlMs: z.number().int().min(0).nullable().optional(),
    pollIntervalMs: z.number().int().min(0).optional(),
  })
  .passthrough();
export type McpTaskHandle = z.infer<typeof mcpTaskHandleSchema>;

/** The era an upstream was found to speak: 2026-07-28, or the 2025 handshake (spec 175 D9). */
export const MCP_UPSTREAM_ERAS = ["2026", "2025"] as const;
export const mcpUpstreamEraSchema = z.enum(MCP_UPSTREAM_ERAS);
export type McpUpstreamEra = z.infer<typeof mcpUpstreamEraSchema>;

export type McpEra =
  /** A 2026-era request (per-request `_meta`, or `server/discover`). */
  | { readonly era: "modern"; readonly version: string }
  /** Handled as before: `initialize`, sessions, `ping`. */
  | { readonly era: "legacy" }
  /** Names a protocol version this build does not serve: answer -32022. */
  | { readonly era: "unsupported"; readonly requested: string };

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** The `_meta` object of a JSON-RPC request's params, when it is one. */
export const mcpMetaOf = (message: unknown): Record<string, unknown> | null => {
  if (!isObject(message) || !isObject(message.params)) return null;
  const meta = message.params._meta;
  return isObject(meta) ? meta : null;
};

/** The protocol version a request's `_meta` names; undefined when it names none. */
export const mcpRequestedVersion = (message: unknown): string | undefined => {
  const v = mcpMetaOf(message)?.[MCP_META.protocolVersion];
  return v === undefined ? undefined : typeof v === "string" ? v : String(v);
};

/**
 * Which era a JSON-RPC request belongs to (spec 175 D1). A request is modern when its `_meta`
 * names a served modern version, or its method is `server/discover` and it names no version.
 * A `_meta` version that is a known legacy one is handled as legacy; any other version is
 * unsupported. Everything else is legacy, exactly as before this revision.
 */
export const mcpEraOf = (message: unknown): McpEra => {
  const requested = mcpRequestedVersion(message);
  if (requested !== undefined) {
    if (MCP_MODERN_VERSIONS.includes(requested)) return { era: "modern", version: requested };
    if (MCP_LEGACY_VERSIONS.includes(requested)) return { era: "legacy" };
    return { era: "unsupported", requested };
  }
  if (isObject(message) && message.method === "server/discover") {
    return { era: "modern", version: MCP_PROTOCOL_2026 };
  }
  return { era: "legacy" };
};

export interface Traceparent {
  readonly traceId: string;
  readonly parentId: string;
  readonly flags: string;
}

const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

/** A W3C `traceparent` (version 00), or null when it is not one or has an all-zero id. */
export const parseTraceparent = (value: unknown): Traceparent | null => {
  if (typeof value !== "string") return null;
  const m = TRACEPARENT.exec(value.trim());
  if (!m) return null;
  const [, traceId, parentId, flags] = m as unknown as [string, string, string, string];
  if (/^0+$/.test(traceId) || /^0+$/.test(parentId)) return null;
  return { traceId, parentId, flags };
};

export interface TraceContext {
  readonly traceparent: string;
  readonly tracestate?: string;
}

/**
 * The trace context of a request: `_meta` first, the HTTP header as the fallback (D8). An invalid
 * `traceparent` is no context; `tracestate` only travels with a valid `traceparent`.
 */
export const traceContextOf = (
  message: unknown,
  headers: { readonly traceparent?: string | undefined; readonly tracestate?: string | undefined },
): TraceContext | null => {
  const meta = mcpMetaOf(message);
  const fromMeta = meta?.[MCP_META.traceparent];
  if (parseTraceparent(fromMeta) !== null) {
    const state = meta?.[MCP_META.tracestate];
    return {
      traceparent: (fromMeta as string).trim(),
      ...(typeof state === "string" && state !== "" ? { tracestate: state } : {}),
    };
  }
  if (parseTraceparent(headers.traceparent) !== null) {
    return {
      traceparent: (headers.traceparent as string).trim(),
      ...(headers.tracestate ? { tracestate: headers.tracestate } : {}),
    };
  }
  return null;
};
