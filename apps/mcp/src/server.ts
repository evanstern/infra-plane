// MCP endpoint at /mcp (T033, research R6). Stateless Streamable HTTP: one McpServer and one
// transport per request, JSON responses. Agent keys are checked before the transport with the
// SDK's requireBearerAuth; the key id rides in authInfo into every tool handler.
//
// Every tool is registered through registerAuditedTool, which writes an `allowed` entry when an
// authenticated call is dispatched (and skips the handler if that write fails), then one outcome
// entry: `succeeded`, `refused` (handler threw ToolRefusal) or `failed`.
import { defaultMessage, type ErrorCode, errorEnvelope } from "@infra-plane/contracts";
import { type Actor, type AuditService, isPortError, type PortError } from "@infra-plane/core";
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
import { z } from "zod";
import type { McpServices } from "./env.js";
import { registerAuditTools } from "./tools/audit.js";
import { registerBackupTools } from "./tools/backups.js";
import { registerInventoryTools } from "./tools/inventory.js";
import { registerPlanTools } from "./tools/plans.js";
import { registerQaTools } from "./tools/qa.js";
import { registerSnapshotTools } from "./tools/snapshots.js";
import { registerTimelineTools } from "./tools/timeline.js";

/** Seconds an authInfo stays valid inside one request. Keys never expire; each request re-verifies. */
const AUTH_INFO_TTL_SEC = 300;

export interface ToolCaller {
  readonly keyId: string;
  readonly keyName: string;
  readonly actor: Actor;
}

/** An McpServer bound to the audit service its tools write to. */
export interface AuditedToolHost {
  readonly mcp: McpServer;
  readonly audit: AuditService;
}

/**
 * Thrown by a tool handler to refuse the call; the message becomes the tool error text and the
 * audit reason, and `code` (a registry code) rides in the tool error's structured content.
 */
export class ToolRefusal extends Error {
  constructor(
    message: string,
    readonly code: ErrorCode,
    /** The human sentence for the structured content; defaults to the message. */
    readonly detail: string = message,
  ) {
    super(message);
    this.name = "ToolRefusal";
  }
}

/** A gate or Q&A refusal as a tool refusal: the same registry code the HTTP API reports. */
export const refusalOf = (err: {
  readonly code: ErrorCode;
  readonly message: string;
}): ToolRefusal => new ToolRefusal(`${err.code}: ${err.message}`, err.code, err.message);

/** The registry code for a PortError that escapes a tool (FR-006: this surface's own mapping). */
export const portErrorToolCode = (err: PortError): ErrorCode => {
  switch (err.code) {
    case "Unreachable":
      return "unreachable";
    case "NotFound":
      return "not-found";
    case "Forbidden":
      return "forbidden";
    case "Invalid":
      return "bad-input";
    case "Conflict":
    case "Exists":
    case "VersionConflict":
      return "stale-version";
    case "Unsupported":
      return "unsupported";
  }
};

// biome-ignore lint/suspicious/noExplicitAny: any zod object shape is acceptable here
type AnyObjectSchema = z.ZodObject<any>;

export interface AuditedToolDef<S extends AnyObjectSchema> {
  readonly description: string;
  readonly title?: string;
  /** Defaults to an empty object schema. */
  readonly inputSchema?: S;
  readonly annotations?: ToolAnnotations;
  /** Audit `target` for a call, for example { vmid }. */
  readonly target?: (args: z.infer<S>) => Readonly<Record<string, unknown>> | null;
  /** Audit `target` taken from the result, for ids the call creates (the answer id of a question). */
  readonly resultTarget?: (
    result: Record<string, unknown>,
  ) => Readonly<Record<string, unknown>> | null;
  /** Audit `planId` for a call. */
  readonly planId?: (args: z.infer<S>) => string | null;
}

/** The handler's return value becomes structuredContent plus a JSON text block. */
export type AuditedToolHandler<S extends AnyObjectSchema> = (
  args: z.infer<S>,
  caller: ToolCaller,
) => Promise<Record<string, unknown>>;

const callerOf = (authInfo: AuthInfo | undefined): ToolCaller | null => {
  const keyId = authInfo?.extra?.keyId;
  const keyName = authInfo?.extra?.keyName;
  if (typeof keyId !== "string" || typeof keyName !== "string") return null;
  return { keyId, keyName, actor: { kind: "agent", keyId } };
};

/** The tool error: readable text as before, plus `{ error: { code, message } }` as structured content. */
const toolError = (text: string, code: ErrorCode, message?: string): CallToolResult => ({
  isError: true,
  content: [{ type: "text", text }],
  structuredContent: errorEnvelope(code, message),
});

export const registerAuditedTool = <S extends AnyObjectSchema>(
  host: AuditedToolHost,
  name: string,
  def: AuditedToolDef<S>,
  handler: AuditedToolHandler<S>,
): void => {
  // zod 4 objects implement Standard Schema with JSON Schema; the cast only erases the generic.
  const schema = (def.inputSchema ?? z.object({})) as unknown as StandardSchemaWithJSON<
    Record<string, unknown>
  >;
  host.mcp.registerTool(
    name,
    {
      description: def.description,
      inputSchema: schema,
      ...(def.title !== undefined ? { title: def.title } : {}),
      ...(def.annotations !== undefined ? { annotations: def.annotations } : {}),
    },
    async (args, ctx): Promise<CallToolResult> => {
      const typedArgs = args as z.infer<S>;
      const caller = callerOf(ctx.http?.authInfo);
      const base = {
        surface: "mcp" as const,
        tool: name,
        args: typedArgs,
        target: def.target?.(typedArgs) ?? null,
        planId: def.planId?.(typedArgs) ?? null,
      };
      if (!caller) {
        await host.audit.record({
          ...base,
          actor: { kind: "anonymous" },
          outcome: "refused",
          reason: "no agent key on the call",
        });
        return toolError("unauthenticated", "unauthenticated");
      }
      // Intent first: if the audit log cannot take it, the tool does not run.
      await host.audit.record({ ...base, actor: caller.actor, outcome: "allowed" });
      try {
        const result = await handler(typedArgs, caller);
        // A tool that creates a plan (plan_change) links its entry to the new plan.
        const created =
          base.planId === null &&
          typeof result.id === "string" &&
          result.id.startsWith("urn:infra-plane:plan:")
            ? result.id
            : null;
        await host.audit.record({
          ...base,
          ...(created ? { planId: created } : {}),
          ...(def.resultTarget ? { target: def.resultTarget(result) ?? base.target } : {}),
          actor: caller.actor,
          outcome: "succeeded",
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
          structuredContent: result,
        };
      } catch (err) {
        const refused = err instanceof ToolRefusal;
        const reason = err instanceof Error ? err.message : "tool failed";
        await host.audit.record({
          ...base,
          actor: caller.actor,
          outcome: refused ? "refused" : "failed",
          reason,
        });
        if (err instanceof ToolRefusal) return toolError(reason, err.code, err.detail);
        // An unexpected failure keeps its text; the structured message is the code's fixed sentence.
        const code = isPortError(err) ? portErrorToolCode(err) : "internal";
        return toolError(`${name} failed: ${reason}`, code, defaultMessage(code));
      }
    },
  );
};

/** Registers every agent tool. Later tasks add their tools here. */
export const registerTools = (host: AuditedToolHost, services: McpServices): void => {
  registerAuditedTool(
    host,
    "whoami",
    {
      description: "Returns the id and name of the agent key this session authenticates with.",
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async (_args, caller) => ({ keyId: caller.keyId, name: caller.keyName }),
  );
  registerInventoryTools(host, services);
  registerPlanTools(host, services);
  registerSnapshotTools(host, services);
  registerBackupTools(host, services);
  registerAuditTools(host, services);
  registerQaTools(host, services);
  registerTimelineTools(host, services);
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
            extra: { keyId: key.id, keyName: key.name },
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
    registerTools({ mcp, audit }, services);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await mcp.connect(transport);
    return transport.handleRequest(c.req.raw, { authInfo: auth });
  };
