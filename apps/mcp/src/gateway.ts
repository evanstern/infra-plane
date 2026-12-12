// The MCP auth gateway route (spec 077, ADR-0070): ALL /mcp/gateway/:upstream. It speaks Streamable
// HTTP to the caller (one JSON-RPC message per POST, a JSON reply) and relays to the named upstream.
// All decisions (caller auth, key scope, tool policy, method allow-list, audit) are in the core's
// gateway; this handler only moves bytes: it reads the body, hands the request over and writes the
// reply. It is a separate route from /mcp, so infra-plane's own tools and proxied ones never mix.
import { type ErrorCode, errorEnvelope } from "@infra-plane/contracts";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import type { McpServices } from "./env.js";
import type { McpHandlerOptions } from "./server.js";

/** The largest request body relayed (bytes of text). */
export const MAX_GATEWAY_BODY = 4 * 1024 * 1024;

const refuse = (c: Context, code: ErrorCode, status: 404): Response =>
  c.json(errorEnvelope(code), status);

export const createGatewayHandler =
  (services: McpServices, options: McpHandlerOptions) =>
  async (c: Context): Promise<Response> => {
    const gateway = services.gateway;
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
    const reply = await gateway.handle({
      httpMethod: c.req.method,
      authorization: c.req.header("authorization"),
      hasSessionCookie: getCookie(c, options.sessionCookieName) !== undefined,
      upstream: c.req.param("upstream") ?? "",
      body,
      bodyInvalid,
      ...(sessionId ? { sessionId } : {}),
      ...(protocolVersion ? { protocolVersion } : {}),
    });
    const headers = new Headers(reply.headers);
    if (reply.body === null) return new Response(null, { status: reply.status, headers });
    headers.set("content-type", "application/json");
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers });
  };
