// Gateway caller authentication status (spec 180 D1, D3): whether OAuth callers and which delegation
// adapters are on. Read only and owner only; the view carries no key, secret or token.
//
// GET /api/gateway-callers → GatewayCallerAuthStatus (gateway.callers.view)
import type { GatewayCallerAuthStatus } from "@infra-plane/contracts";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

const OFF: GatewayCallerAuthStatus = {
  oauth: { enabled: false, issuer: null, audience: null, upstreamsClaim: "mcp_upstreams" },
  delegation: { adapters: [] },
};

export const gatewayCallerRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();
  r.get("/", (c) =>
    audited(c, "gateway.callers.view", {}, async () => c.json(c.get("services").callerAuth ?? OFF)),
  );
  return r;
};
