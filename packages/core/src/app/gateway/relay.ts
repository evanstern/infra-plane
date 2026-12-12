// The MCP auth gateway's relay (ADR-0070, spec 077): one JSON-RPC message in, one reply out. It
// authenticates the caller through the caller-auth port, checks that the key lists the upstream,
// applies the upstream's tool policy and method allow-list, relays through the upstream port, and
// writes ONE audit entry per message with the final outcome: no arguments and no results, only a
// SHA-256 of the arguments (D7). The HTTP surface (apps/mcp) only moves bytes in and out.
import { createHash } from "node:crypto";
import {
  type ErrorCode,
  errorEnvelope,
  GATEWAY_RPC_CODES,
  isGatewayMethod,
  MCP_UPSTREAM_NAME_PATTERN,
  statusOf,
} from "@infra-plane/contracts";
import { type Actor, canonicalJson } from "../../domain/audit.js";
import { callerReaches, type GatewayCallerAuthPort } from "../../ports/gateway-caller-auth.js";
import {
  isMcpUpstreamError,
  type JsonRpcMessage,
  type McpSendOptions,
  type McpUpstreamPort,
} from "../../ports/mcp-upstream.js";
import type { AuditService } from "../audit-service.js";
import {
  adapterFor,
  buildTarget,
  type EffectiveUpstream,
  listAllTools,
  type UpstreamEnvReader,
} from "./client.js";
import {
  filterToolsReply,
  policyNeedsTools,
  toolDecision,
  toolsOfReply,
  type UpstreamTool,
} from "./policy.js";
import { createToolCache } from "./tool-cache.js";
import type { GatewayUpstreamService } from "./upstreams.js";

/** One HTTP request to `/mcp/gateway/:upstream`, as the surface hands it over. */
export interface GatewayRequest {
  readonly httpMethod: string;
  readonly authorization: string | undefined;
  /** An operator session cookie came with the request (refused without a bearer). */
  readonly hasSessionCookie: boolean;
  /** The `:upstream` path segment, as sent. */
  readonly upstream: string;
  /** The parsed JSON body; `undefined` when absent. */
  readonly body: unknown;
  /** True when the body was present but not JSON. */
  readonly bodyInvalid?: boolean;
  readonly sessionId?: string;
  readonly protocolVersion?: string;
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
  handle(request: GatewayRequest): Promise<GatewayReply>;
}

export interface GatewayOptions {
  readonly callerAuth: GatewayCallerAuthPort;
  readonly upstreams: GatewayUpstreamService;
  readonly adapters: Readonly<Record<string, McpUpstreamPort>>;
  readonly audit: Pick<AuditService, "record">;
  readonly clock: () => Date;
  readonly readEnv?: UpstreamEnvReader;
  readonly mode?: "http" | "fake";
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

const ACCEPTED: GatewayReply = { status: 202, headers: HEADERS, body: null };

type Outcome = "succeeded" | "refused" | "failed";

export const createGateway = (opts: GatewayOptions): GatewayService => {
  const readEnv: UpstreamEnvReader = opts.readEnv ?? ((n) => process.env[n]);
  const cache = createToolCache(opts.clock);
  const cacheKey = (up: EffectiveUpstream) => `${up.transport}|${up.url}`;

  /** The tools of an upstream for a policy decision: cached 60 s, fetched when stale. */
  const toolsFor = async (
    up: EffectiveUpstream,
    port: McpUpstreamPort,
    target: Parameters<typeof listAllTools>[1],
    options: McpSendOptions,
  ): Promise<readonly UpstreamTool[]> => {
    const hit = cache.get(up.name, cacheKey(up));
    if (hit) return hit;
    const tools = await listAllTools(port, target, options);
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
  ): Promise<boolean> => {
    try {
      await opts.audit.record({
        actor,
        surface: "gateway",
        tool,
        target,
        args,
        outcome,
        reason,
      });
      return true;
    } catch {
      return false;
    }
  };

  const auditDown = (): GatewayReply => envelopeReply("store-unavailable");

  return {
    mode: opts.mode ?? "http",
    upstreams: opts.upstreams,

    async handle(req) {
      const anonymous: Actor = { kind: "anonymous" };
      if (req.httpMethod !== "POST") {
        return {
          status: 405,
          headers: { ...HEADERS, allow: "POST" },
          body: errorEnvelope("bad-input", "The gateway accepts POST only."),
        };
      }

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
          headers: { ...HEADERS, "www-authenticate": 'Bearer error="invalid_request"' },
          body: errorEnvelope(
            "unauthenticated",
            "An agent key is required; session cookies are not accepted.",
          ),
        };
      }
      const auth = await opts.callerAuth.authenticate(req.authorization);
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
          "www-authenticate": auth.reason === "missing" ? "Bearer" : 'Bearer error="invalid_token"',
        });
      }
      const caller = auth.caller;
      const actor: Actor = { kind: "agent", keyId: caller.id };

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
      const finish = async (
        outcome: Outcome,
        reason: string | null,
        reply: GatewayReply,
      ): Promise<GatewayReply> => {
        const ok = await record(
          actor,
          toolName,
          {
            upstream: req.upstream,
            ...subject,
            durationMs: Math.max(0, opts.clock().getTime() - started),
          },
          { argsSha256: argsHash },
          outcome,
          reason,
        );
        return ok ? reply : auditDown();
      };

      // 2. May this key reach the upstream? Checked before the upstream is looked up, so a key
      //    that does not list a name learns nothing about whether the name exists.
      if (!callerReaches(caller, req.upstream)) {
        return finish("refused", "gateway.not_allowed", envelopeReply("gateway.not_allowed"));
      }
      const up = MCP_UPSTREAM_NAME_PATTERN.test(req.upstream)
        ? await opts.upstreams.resolve(req.upstream)
        : null;
      if (!up) {
        return finish(
          "refused",
          "gateway.unknown_upstream",
          envelopeReply("gateway.unknown_upstream"),
        );
      }
      if (!up.enabled) {
        return finish(
          "refused",
          "gateway.upstream_disabled",
          envelopeReply("gateway.upstream_disabled"),
        );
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

      // 4. Method allow-list (D6).
      if (!isGatewayMethod(rpc.method)) {
        return refuseRpc(GATEWAY_RPC_CODES.methodNotFound, "gateway.method_not_allowed");
      }

      // 5. The upstream, its header values, and the tool policy for a call.
      const built = buildTarget(up, readEnv);
      let port: McpUpstreamPort;
      try {
        if (!built.ok) {
          // A name only, never a value.
          return finish(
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
          );
        }
        port = adapterFor(opts.adapters, up.transport);
      } catch {
        return finish("failed", "gateway.upstream_error", envelopeReply("gateway.upstream_error"));
      }
      const options: McpSendOptions = {
        ...(req.sessionId ? { sessionId: req.sessionId } : {}),
        ...(req.protocolVersion ? { protocolVersion: req.protocolVersion } : {}),
      };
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
          isNotification
            ? envelopeReply(code)
            : rpcRefusal(rpc.id, GATEWAY_RPC_CODES.upstream, code),
        );
      };

      try {
        if (isTools) {
          const name = typeof params.name === "string" ? params.name : "";
          let tool: UpstreamTool | undefined;
          if (policyNeedsTools(up.policy, up.allowTools, name)) {
            const tools = await toolsFor(up, port, built.target, options);
            tool = tools.find((t) => t.name === name);
          }
          if (!toolDecision(up.policy, up.allowTools, name, tool).allowed) {
            return refuseRpc(GATEWAY_RPC_CODES.denied, "gateway.tool_not_allowed");
          }
        }

        const res = await port.send(built.target, rpc, options);
        if (res.kind === "accepted") return finish("succeeded", null, ACCEPTED);
        const sessionHeader: Record<string, string> = res.sessionId
          ? { "mcp-session-id": res.sessionId }
          : {};
        let reply = res.message;
        if (rpc.method === "tools/list" && !reply.error) {
          const listed = toolsOfReply(reply);
          if (listed) {
            const isFirstPage = !(typeof params.cursor === "string" && params.cursor !== "");
            if (isFirstPage && listed.nextCursor === null) {
              cache.set(up.name, cacheKey(up), listed.tools);
              opts.upstreams.noteToolCount(up.name, listed.tools.length);
            }
            reply = filterToolsReply(reply, up.policy, up.allowTools);
          }
        }
        const out: GatewayReply = {
          status: 200,
          headers: { ...HEADERS, ...sessionHeader },
          body: reply,
        };
        return reply.error
          ? finish("failed", "gateway.upstream_error", out)
          : finish("succeeded", null, out);
      } catch (err) {
        return failure(err);
      }
    },
  };
};
