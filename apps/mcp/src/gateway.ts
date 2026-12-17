// The MCP auth gateway route (spec 077, ADR-0070): ALL /mcp/gateway/:upstream. It speaks Streamable
// HTTP to the caller (one JSON-RPC message per POST, a JSON reply) and relays to the named upstream.
// All decisions (caller auth, key scope, tool policy, method allow-list, audit) are in the gateway
// package; this handler only moves bytes: it reads the body, hands the request over and writes the
// reply. It is a separate route from /mcp, so infra-plane's own tools and proxied ones never mix.
import { type ErrorCode, errorEnvelope } from "@infra-plane/contracts";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import type { McpHandlerOptions } from "./server.js";

/**
 * What this route needs of the gateway (spec 171): one HTTP request in, one reply out. The gateway
 * package's service satisfies it structurally; this app imports only the core and the contracts.
 */
export interface GatewayHttpHandler {
  handle(request: {
    readonly httpMethod: string;
    readonly authorization: string | undefined;
    readonly hasSessionCookie: boolean;
    readonly upstream: string;
    readonly bundle?: string;
    readonly body: unknown;
    readonly bodyInvalid?: boolean;
    readonly sessionId?: string;
    readonly protocolVersion?: string;
    readonly mcpMethod?: string;
    readonly mcpName?: string;
    readonly traceparent?: string;
    readonly tracestate?: string;
  }): Promise<{
    readonly status: number;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: unknown | null;
  }>;
}

/** The largest request body relayed (bytes of text). */
export const MAX_GATEWAY_BODY = 4 * 1024 * 1024;

const refuse = (c: Context, code: ErrorCode, status: 404): Response =>
  c.json(errorEnvelope(code), status);

export const createGatewayHandler =
  (gateway: GatewayHttpHandler | undefined, options: McpHandlerOptions) =>
  async (c: Context): Promise<Response> => {
    if (!gateway) return refuse(c, "gateway.unknown_upstream", 404);

    let body: unknown;
    let bodyInvalid = false;
    if (c.req.method === "POST") {
      const text = await c.req.text();
      if (text.length > MAX_GATEWAY_BODY) bodyInvalid = true;
      else if (text !== "") {
        try {
          body = JSON.parse(text);
        } catch {
          bodyInvalid = true;
        }
      } else bodyInvalid = true;
    }

    const sessionId = c.req.header("mcp-session-id");
    const protocolVersion = c.req.header("mcp-protocol-version");
    const mcpMethod = c.req.header("mcp-method");
    const mcpName = c.req.header("mcp-name");
    const traceparent = c.req.header("traceparent");
    const tracestate = c.req.header("tracestate");
    const reply = await gateway.handle({
      httpMethod: c.req.method,
      authorization: c.req.header("authorization"),
      hasSessionCookie: getCookie(c, options.sessionCookieName) !== undefined,
      upstream: c.req.param("upstream") ?? "",
      ...(c.req.param("bundle") !== undefined ? { bundle: c.req.param("bundle") as string } : {}),
      body,
      bodyInvalid,
      ...(sessionId ? { sessionId } : {}),
      ...(protocolVersion ? { protocolVersion } : {}),
      ...(mcpMethod !== undefined ? { mcpMethod } : {}),
      ...(mcpName !== undefined ? { mcpName } : {}),
      ...(traceparent ? { traceparent } : {}),
      ...(tracestate ? { tracestate } : {}),
    });
    const headers = new Headers(reply.headers);
    if (reply.body === null) return new Response(null, { status: reply.status, headers });
    headers.set("content-type", "application/json");
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers });
  };
