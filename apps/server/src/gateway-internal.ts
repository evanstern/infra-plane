// The gateway's internal routes (spec 171 D7): how the app, in another container, asks the tool
// gateway for the catalog of offered tools and for one pass-through call. POST only, JSON bodies
// checked against the contracts schemas, authenticated by one shared service token sent as a
// bearer. The token is read from the environment variable named by IP_GATEWAY_TOKEN_ENV at start,
// compared in constant time, and never logged or stored. A missing or wrong token is a 401 with the
// `gateway.not_allowed` envelope. Calls are audited by the gateway's relay, as in process.
import { createHash, timingSafeEqual } from "node:crypto";
import { errorEnvelope, extCallRequestSchema } from "@infra-plane/contracts";
import type { ToolGatewayPort } from "@infra-plane/core";
import { Hono } from "hono";

export const GATEWAY_INTERNAL_PREFIX = "/gateway/internal";

const digest = (v: string): Buffer => createHash("sha256").update(v).digest();

/** True when the `Authorization` header carries exactly the expected bearer token. */
export const bearerMatches = (header: string | undefined, token: string): boolean => {
  const m = header === undefined ? null : /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!m?.[1]) return false;
  return timingSafeEqual(digest(m[1]), digest(token));
};

export const gatewayInternalRoutes = (opts: {
  readonly gateway: ToolGatewayPort;
  readonly token: string;
}): Hono => {
  const r = new Hono();

  r.use("*", async (c, next) => {
    if (!bearerMatches(c.req.header("authorization"), opts.token)) {
      return c.json(errorEnvelope("gateway.not_allowed"), 401, {
        "www-authenticate": "Bearer",
        "cache-control": "no-store",
      });
    }
    await next();
  });

  r.post("/ext/catalog", async (c) => c.json(await opts.gateway.extCatalog()));

  r.post("/ext/call", async (c) => {
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      return c.json(errorEnvelope("bad-input", "The request body is not JSON."), 400);
    }
    const parsed = extCallRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        errorEnvelope("bad-input", "The request body is not a pass-through call."),
        400,
      );
    }
    return c.json(await opts.gateway.callExt(parsed.data));
  });

  return r;
};
