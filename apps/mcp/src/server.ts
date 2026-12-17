// MCP endpoint at /mcp (T033, research R6). Stateless Streamable HTTP: one McpServer and one
// transport per request, JSON responses. Agent keys are checked before the transport with the
// SDK's requireBearerAuth; the key id rides in authInfo into every tool handler.
//
// Tools come from the core's operation registry (spec 037). Per request, the caller's tool set
// (the key's tool-set id; none means the default agent set) is resolved against the ports'
// capabilities: only operations in the set whose required port features hold are registered, so
// anything else is unknown to this server (tools/list omits it, a call to it fails). The resolved
// operations are walked in set order; registerOperation maps one operation to one MCP tool and
// renders invokeOperation's result as a CallToolResult. The audit trail (`allowed`, then
// `succeeded`, `refused` or `failed`) is written by invokeOperation. A key naming an unknown tool
// set sees no tools, and the handler logs one warning for the request.
import {
  defaultMessage,
  type ErrorCode,
  errorEnvelope,
  MCP_META,
  MCP_PROTOCOL_2026,
  traceContextOf,
} from "@infra-plane/contracts";
import {
  type AnyOperation,
  buildExtOperations,
  createRegistry,
  extToolName,
  invokeOperation,
  type OperationRegistry,
  operationRegistry,
  operationVisible,
  portFeatures,
  resolveKeyToolSet,
} from "@infra-plane/core";
import {
  type AuthInfo,
  type CallToolResult,
  createMcpHandler as createSdkMcpHandler,
  isLegacyRequest,
  McpServer,
  OAuthError,
  OAuthErrorCode,
  requireBearerAuth,
  type StandardSchemaWithJSON,
  type ToolAnnotations,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import type { McpServices } from "./env.js";

/** How long a 2026-era client may reuse `tools/list` and `server/discover` (spec 175 D2). */
const LIST_TTL_MS = 60_000;

/** Seconds an authInfo stays valid inside one request. Keys never expire; each request re-verifies. */
const AUTH_INFO_TTL_SEC = 300;

/**
 * A `server/discover` POST that names no version is a probe (spec 175 D1): it is 2026-era by its
 * method. The SDK classifies an envelope-less request as 2025 handling, so the probe is given the
 * envelope it implies (the current revision, no client capabilities) before it goes to the per-request handler. Anything
 * else, or a probe that already carries an envelope, is null and is routed as it came.
 */
const asDiscoverProbe = async (request: Request): Promise<Request | null> => {
  if (request.method !== "POST") return null;
  let body: unknown;
  try {
    body = await request.clone().json();
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const message = body as { method?: unknown; params?: unknown };
  if (message.method !== "server/discover") return null;
  const params =
    typeof message.params === "object" && message.params !== null && !Array.isArray(message.params)
      ? (message.params as Record<string, unknown>)
      : {};
  const meta =
    typeof params._meta === "object" && params._meta !== null && !Array.isArray(params._meta)
      ? (params._meta as Record<string, unknown>)
      : {};
  if (MCP_META.protocolVersion in meta) return null;
  const headers = new Headers(request.headers);
  headers.set("mcp-protocol-version", MCP_PROTOCOL_2026);
  headers.set("mcp-method", "server/discover");
  return new Request(request.url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      ...message,
      params: {
        ...params,
        _meta: {
          [MCP_META.clientCapabilities]: {},
          ...meta,
          [MCP_META.protocolVersion]: MCP_PROTOCOL_2026,
        },
      },
    }),
  });
};

interface ToolCaller {
  readonly keyId: string;
  readonly keyName: string;
}

const callerOf = (authInfo: AuthInfo | undefined): ToolCaller | null => {
  const keyId = authInfo?.extra?.keyId;
  const keyName = authInfo?.extra?.keyName;
  if (typeof keyId !== "string" || typeof keyName !== "string") return null;
  return { keyId, keyName };
};

/** The tool error: readable text as before, plus `{ error: { code, message } }` as structured content. */
const toolError = (text: string, code: ErrorCode, message?: string): CallToolResult => ({
  isError: true,
  content: [{ type: "text", text }],
  structuredContent: errorEnvelope(code, message),
});

/** An operation's hints as MCP annotations; none when the operation declares no hints. */
const annotationsOf = (op: AnyOperation): ToolAnnotations | undefined => {
  const h = op.hints;
  if (!h) return undefined;
  return {
    ...(h.readOnly !== undefined ? { readOnlyHint: h.readOnly } : {}),
    ...(h.destructive !== undefined ? { destructiveHint: h.destructive } : {}),
    ...(h.idempotent !== undefined ? { idempotentHint: h.idempotent } : {}),
    ...(h.openWorld !== undefined ? { openWorldHint: h.openWorld } : {}),
  };
};

/** An object schema that only checks for an object and advertises `json` as its input schema. */
const passThroughSchema = (
  json: Readonly<Record<string, unknown>>,
): StandardSchemaWithJSON<Record<string, unknown>> => ({
  "~standard": {
    version: 1,
    vendor: "infra-plane",
    validate: (value) =>
      typeof value === "object" && value !== null && !Array.isArray(value)
        ? { value: value as Record<string, unknown> }
        : { issues: [{ message: "arguments must be an object" }] },
    jsonSchema: { input: () => ({ ...json }), output: () => ({ ...json }) },
  },
});

/** Registers one operation as an MCP tool (a pass-through tool as `ext_<server>_<tool>`). */
export const registerOperation = (
  mcp: McpServer,
  registry: OperationRegistry,
  op: AnyOperation,
  services: McpServices,
): void => {
  // zod 4 objects implement Standard Schema with JSON Schema; the cast only erases the generic.
  // A pass-through tool advertises its server's own schema (spec 078 D7); the operation validates
  // the arguments itself, so a bad call gets `ext.arguments_invalid` and is audited.
  const schema = op.inputJsonSchema
    ? passThroughSchema(op.inputJsonSchema)
    : (op.input as unknown as StandardSchemaWithJSON<Record<string, unknown>>);
  const annotations = annotationsOf(op);
  mcp.registerTool(
    extToolName(op),
    {
      description: op.description,
      inputSchema: schema,
      ...(op.title !== undefined ? { title: op.title } : {}),
      ...(annotations !== undefined ? { annotations } : {}),
    },
    async (args, ctx): Promise<CallToolResult> => {
      const caller = callerOf(ctx.http?.authInfo);
      // The caller's trace (spec 175 D8): `_meta` first, the header as the fallback. It rides on
      // the call's audit target, so the exported spans continue the caller's trace (ADR-0111).
      const header = ctx.http?.req?.headers;
      const trace = traceContextOf(
        { params: { _meta: ctx.mcpReq._meta } },
        {
          traceparent: header?.get("traceparent") ?? undefined,
          tracestate: header?.get("tracestate") ?? undefined,
        },
      );
      const result = await invokeOperation(registry, op.id, args, {
        ...(trace
          ? {
              targetExtra: {
                traceparent: trace.traceparent,
                ...(trace.tracestate ? { tracestate: trace.tracestate.slice(0, 512) } : {}),
              },
            }
          : {}),
        services,
        actor: caller ? { kind: "agent", keyId: caller.keyId } : { kind: "anonymous" },
        surface: "mcp",
        ...(caller ? { caller } : {}),
      });
      switch (result.kind) {
        case "ok":
          return {
            content: [{ type: "text", text: JSON.stringify(result.value) }],
            structuredContent: result.value,
          };
        case "unauthenticated":
          return toolError("unauthenticated", "unauthenticated");
        case "refused":
          return toolError(result.message, result.code, result.detail);
        case "failed":
          // An unexpected failure keeps its text; the structured message is the code's fixed sentence.
          return toolError(
            `${op.id} failed: ${result.reason}`,
            result.code,
            defaultMessage(result.code),
          );
        case "invalid":
          return toolError(
            result.issues.map((i) => i.message).join("; "),
            "bad-input",
            defaultMessage("bad-input"),
          );
        case "unknown-operation":
          return toolError(`unknown tool ${op.id}`, "not-found", defaultMessage("not-found"));
      }
    },
  );
};

/** Registers every operation of the registry, in order (or of its resolved subset). */
export const registerTools = (
  mcp: McpServer,
  services: McpServices,
  registry: OperationRegistry = operationRegistry,
): void => {
  for (const op of registry.list) registerOperation(mcp, registry, op, services);
};

export interface McpHandlerOptions {
  /** The operator session cookie's name; a request carrying it without a bearer is refused. */
  readonly sessionCookieName: string;
}

/** Hono handler for every method on /mcp, over the services the composition root hands in. */
export const createMcpHandler = (services: McpServices, options: McpHandlerOptions) => {
  /** One server for one request: the caller's tool set, resolved now, registered as MCP tools. */
  const buildServer = async (auth: AuthInfo): Promise<McpServer> => {
    // `tools/list` is filtered per caller by tool set, tier and policy, so a 2026-era client may
    // cache it for a minute and only for the same key (spec 175 D2). 2025 results never carry it.
    const mcp = new McpServer(
      { name: "infra-plane", version: "0.0.0" },
      {
        cacheHints: {
          "tools/list": { ttlMs: LIST_TTL_MS, cacheScope: "private" },
          "server/discover": { ttlMs: LIST_TTL_MS, cacheScope: "private" },
        },
      },
    );
    const toolSetId = auth.extra?.toolSet;
    const resolved = resolveKeyToolSet(
      operationRegistry,
      typeof toolSetId === "string" ? toolSetId : null,
      portFeatures(services),
    );
    if (resolved.warning) console.warn(`mcp: ${resolved.warning}`);
    // Pass-through tools (spec 078 D3): only when the key's tool set names them and its upstreams
    // reach the server; read once per request, so a tool set is fixed for the request.
    const upstreams = auth.extra?.upstreams;
    const ext = resolved.ext
      ? await buildExtOperations(services, {
          servers: resolved.ext,
          callerUpstreams: Array.isArray(upstreams) ? upstreams.map(String) : [],
        })
      : [];
    // An agent key's tier caps what it may do whatever its tool set lists (spec 113 D9e): a tool the
    // tier forbids is not offered, and a call to it is refused by invokeOperation all the same.
    const keyActor = { kind: "agent", keyId: String(auth.extra?.keyId ?? "") } as const;
    const offered: AnyOperation[] = [];
    for (const op of [...resolved.operations, ...ext]) {
      if (await operationVisible(services.authz, keyActor, op)) offered.push(op);
    }
    registerTools(mcp, services, createRegistry(offered));
    return mcp;
  };

  const modernHandler = createSdkMcpHandler(
    async (ctx) => {
      if (!ctx.authInfo) throw new Error("the 2026-era handler was reached without authInfo");
      return buildServer(ctx.authInfo);
    },
    { legacy: "reject" },
  );

  return async (c: Context): Promise<Response> => {
    const { audit, agentKeys } = services;
    const refuse = (reason: string) =>
      audit.record({
        kind: "change",
        actor: { kind: "anonymous" },
        surface: "mcp",
        tool: `${c.req.method} /mcp`,
        outcome: "refused",
        reason,
      });

    const authorization = c.req.header("authorization");
    if (!authorization && getCookie(c, options.sessionCookieName) !== undefined) {
      await refuse("operator session cookies are not accepted on /mcp; use an agent key");
      return c.json(
        errorEnvelope(
          "unauthenticated",
          "An agent key is required; session cookies are not accepted.",
        ),
        401,
        { "WWW-Authenticate": 'Bearer error="invalid_request"' },
      );
    }

    const gate = requireBearerAuth({
      verifier: {
        async verifyAccessToken(token) {
          const key = await agentKeys.verify(token);
          if (!key)
            throw new OAuthError(OAuthErrorCode.InvalidToken, "agent key invalid or revoked");
          return {
            token,
            clientId: key.id,
            scopes: [],
            expiresAt: Math.floor(Date.now() / 1000) + AUTH_INFO_TTL_SEC,
            extra: {
              keyId: key.id,
              keyName: key.name,
              toolSet: key.toolSet,
              upstreams: [...(key.upstreams ?? [])],
            },
          };
        },
      },
    });
    const auth = await gate(c.req.raw);
    if (auth instanceof Response) {
      await refuse(authorization ? "agent key invalid or revoked" : "no agent key");
      return auth;
    }

    // Two eras on one URL (spec 175 D1). A request with no per-request `_meta` envelope is 2025
    // handling, exactly as before: a fresh server and a stateless transport. One that names a
    // 2026-07-28 envelope goes to the SDK's per-request handler, which answers `server/discover`,
    // stamps `resultType` and `serverInfo`, and rejects an unknown version (-32022) or a header
    // that disagrees with the body (-32020).
    const probe = await asDiscoverProbe(c.req.raw);
    if (probe !== null) return modernHandler.fetch(probe, { authInfo: auth });
    if (!(await isLegacyRequest(c.req.raw))) {
      return modernHandler.fetch(c.req.raw, { authInfo: auth });
    }
    const mcp = await buildServer(auth);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await mcp.connect(transport);
    return transport.handleRequest(c.req.raw, { authInfo: auth });
  };
};
