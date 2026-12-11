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
import { defaultMessage, type ErrorCode, errorEnvelope } from "@infra-plane/contracts";
import {
  type AnyOperation,
  invokeOperation,
  type OperationRegistry,
  operationRegistry,
  portFeatures,
  resolveKeyToolSet,
} from "@infra-plane/core";
import {
  type AuthInfo,
  type CallToolResult,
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

/** Seconds an authInfo stays valid inside one request. Keys never expire; each request re-verifies. */
const AUTH_INFO_TTL_SEC = 300;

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

/** Registers one operation as an MCP tool of the same name. */
export const registerOperation = (
  mcp: McpServer,
  registry: OperationRegistry,
  op: AnyOperation,
  services: McpServices,
): void => {
  // zod 4 objects implement Standard Schema with JSON Schema; the cast only erases the generic.
  const schema = op.input as unknown as StandardSchemaWithJSON<Record<string, unknown>>;
  const annotations = annotationsOf(op);
  mcp.registerTool(
    op.id,
    {
      description: op.description,
      inputSchema: schema,
      ...(op.title !== undefined ? { title: op.title } : {}),
      ...(annotations !== undefined ? { annotations } : {}),
    },
    async (args, ctx): Promise<CallToolResult> => {
      const caller = callerOf(ctx.http?.authInfo);
      const result = await invokeOperation(registry, op.id, args, {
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
export const createMcpHandler =
  (services: McpServices, options: McpHandlerOptions) =>
  async (c: Context): Promise<Response> => {
    const { audit, agentKeys } = services;
    const refuse = (reason: string) =>
      audit.record({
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
            extra: { keyId: key.id, keyName: key.name, toolSet: key.toolSet },
          };
        },
      },
    });
    const auth = await gate(c.req.raw);
    if (auth instanceof Response) {
      await refuse(authorization ? "agent key invalid or revoked" : "no agent key");
      return auth;
    }

    const mcp = new McpServer({ name: "infra-plane", version: "0.0.0" });
    const toolSetId = auth.extra?.toolSet;
    const resolved = resolveKeyToolSet(
      operationRegistry,
      typeof toolSetId === "string" ? toolSetId : null,
      portFeatures(services),
    );
    if (resolved.warning) console.warn(`mcp: ${resolved.warning}`);
    registerTools(mcp, services, resolved.registry);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await mcp.connect(transport);
    return transport.handleRequest(c.req.raw, { authInfo: auth });
  };
