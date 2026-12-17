// The app of role `gateway` (spec 171 D6): serves ALL /mcp/gateway/:upstream, the internal routes,
// /healthz and /readyz, and nothing else: no UI, no /api, no sign-in, no /mcp, no schedulers. It
// needs the record store (upstream records, agent keys, audit) and the MCP upstream settings.
import { notFound, onError, SESSION_COOKIE } from "@infra-plane/api";
import type { RecordStorePort } from "@infra-plane/core";
import type { GatewayService } from "@infra-plane/gateway";
import { createGatewayHandler } from "@infra-plane/mcp";
import { Hono } from "hono";
import type { Config } from "./config.js";
import { GATEWAY_INTERNAL_PREFIX, gatewayInternalRoutes } from "./gateway-internal.js";
import { mountDelegationJwks, mountProtectedResourceMetadata } from "./gateway-oauth.js";
import { cachedProbe } from "./middleware/store-guard.js";

export interface GatewayAppDeps {
  readonly store: RecordStorePort;
  readonly gateway: GatewayService;
  readonly clock: () => Date;
  /** The service token the internal routes check; absent: they are not mounted. */
  readonly token?: string | undefined;
  /** Serves the protected-resource metadata when OAuth callers are on (spec 180 D2). */
  readonly config?: Config;
}

export const createGatewayApp = (deps: GatewayAppDeps): Hono => {
  const app = new Hono();
  app.onError(onError);
  app.notFound(notFound);
  const storeUp = cachedProbe(() => deps.store.ping(), deps.clock);

  app.get("/healthz", async (c) => {
    const store = await storeUp();
    return c.json({ ok: store, store, role: "gateway" });
  });
  app.get("/readyz", async (c) => {
    const store = await storeUp();
    return c.json(
      { ready: store, checks: { store: store ? "ok" : "unreachable" } },
      store ? 200 : 503,
    );
  });

  if (deps.config) mountProtectedResourceMetadata(app, deps.config);
  mountDelegationJwks(app, deps.gateway);
  app.all(
    "/mcp/gateway/bundle/:bundle",
    createGatewayHandler(deps.gateway, { sessionCookieName: SESSION_COOKIE }),
  );
  app.all(
    "/mcp/gateway/:upstream",
    createGatewayHandler(deps.gateway, { sessionCookieName: SESSION_COOKIE }),
  );
  if (deps.token) {
    app.route(
      GATEWAY_INTERNAL_PREFIX,
      gatewayInternalRoutes({ gateway: deps.gateway, token: deps.token }),
    );
  }
  return app;
};
