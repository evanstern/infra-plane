// OAuth callers on the gateway (spec 180 D1, D2, ADR-0135): builds the `oauth` caller-auth adapter
// and the caller-auth chain beside agent keys, the endpoint URLs the relay uses for the audience
// check and the `WWW-Authenticate` challenge, and the RFC 9728 protected-resource metadata routes.
// All of it exists only when `IP_GATEWAY_OAUTH=on`; with it off nothing here is built or served.

import { createOAuthCallerAuth } from "@infra-plane/caller-auth-oauth";
import { MCP_UPSTREAM_NAME_PATTERN } from "@infra-plane/contracts";
import {
  type CallerAuthChainEntry,
  createCallerAuthChain,
  type GatewayCallerAuthPort,
  type GatewayResourceUrls,
  type GatewayService,
  looksLikeJwt,
} from "@infra-plane/gateway";
import type { Hono } from "hono";
import type { Config } from "./config.js";

const WELL_KNOWN = "/.well-known/oauth-protected-resource";
/** Agent keys keep their prefix (ADR-0013); everything else shaped like a JWT is an OAuth token. */
const isAgentKey = (token: string): boolean => token.startsWith("ipk_");

export const oauthEnabled = (config: Config): boolean => config.gatewayOAuth.enabled;

/** Agent keys, then OAuth by token shape; agent keys alone when OAuth is off. */
export const buildCallerAuth = (
  config: Config,
  agentKeys: GatewayCallerAuthPort,
  options: { readonly clock: () => Date; readonly fetch?: typeof fetch },
): GatewayCallerAuthPort => {
  const o = config.gatewayOAuth;
  if (!o.enabled || o.issuer === null || o.audience === null) return agentKeys;
  const oauth = createOAuthCallerAuth({
    issuer: o.issuer,
    audience: o.audience,
    ...(o.jwksUrl ? { jwksUrl: o.jwksUrl } : {}),
    upstreamsClaim: o.upstreamsClaim,
    clock: options.clock,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  const entries: CallerAuthChainEntry[] = [
    { port: agentKeys, handles: isAgentKey },
    { port: oauth, handles: (t) => !isAgentKey(t) && looksLikeJwt(t) },
  ];
  return createCallerAuthChain(entries);
};

/** The resource and metadata URL of an endpoint; undefined when OAuth callers are off. */
export const buildResourceUrls = (config: Config): GatewayResourceUrls | undefined => {
  if (!config.gatewayOAuth.enabled) return undefined;
  const base = config.publicUrl;
  const path = (e: { upstream?: string; bundle?: string }): string =>
    e.bundle !== undefined ? `/mcp/gateway/bundle/${e.bundle}` : `/mcp/gateway/${e.upstream ?? ""}`;
  return {
    resourceUrl: (e) => `${base}${path(e)}`,
    metadataUrl: (e) => `${base}${WELL_KNOWN}${path(e)}`,
  };
};

/** The metadata document of one resource (RFC 9728). */
const metadata = (config: Config, resource: string): Record<string, unknown> => ({
  resource,
  authorization_servers: [config.gatewayOAuth.issuer],
  bearer_methods_supported: ["header"],
  ...(config.gatewayOAuth.scopes.length > 0
    ? { scopes_supported: [...config.gatewayOAuth.scopes] }
    : {}),
});

/**
 * The protected-resource metadata routes: the root, and per endpoint (an upstream, a bundle). No
 * route exists when OAuth callers are off, so the answer is the app's own 404.
 */
export const mountProtectedResourceMetadata = (
  // biome-ignore lint/suspicious/noExplicitAny: an app of any environment: the routes read none of it
  app: Hono<any>,
  config: Config,
): void => {
  const o = config.gatewayOAuth;
  if (!o.enabled || o.audience === null) return;
  const urls = buildResourceUrls(config);
  const cache = { "cache-control": "public, max-age=300" };
  const hono = app;
  hono.get(WELL_KNOWN, (c) => c.json(metadata(config, o.audience as string), 200, cache));
  hono.get(`${WELL_KNOWN}/mcp/gateway/bundle/:bundle`, (c) => {
    const bundle = c.req.param("bundle");
    if (!MCP_UPSTREAM_NAME_PATTERN.test(bundle)) return c.notFound();
    return c.json(metadata(config, urls?.resourceUrl({ bundle }) ?? ""), 200, cache);
  });
  hono.get(`${WELL_KNOWN}/mcp/gateway/:upstream`, (c) => {
    const upstream = c.req.param("upstream");
    if (!MCP_UPSTREAM_NAME_PATTERN.test(upstream)) return c.notFound();
    return c.json(metadata(config, urls?.resourceUrl({ upstream }) ?? ""), 200, cache);
  });
};

/**
 * `/.well-known/jwks.json` (spec 180 D5): the public keys an upstream verifies the self-issued
 * delegated tokens against. Public by design; 404 when no adapter signs its own tokens.
 */
export const mountDelegationJwks = (
  // biome-ignore lint/suspicious/noExplicitAny: an app of any environment: the route reads none of it
  app: Hono<any>,
  gateway: Pick<GatewayService, "delegationKeys">,
): void => {
  if (!gateway.delegationKeys) return;
  const keys = gateway.delegationKeys.bind(gateway);
  app.get("/.well-known/jwks.json", async (c) => {
    const set = await keys();
    if (set.keys.length === 0) return c.notFound();
    return c.json(set, 200, { "cache-control": "public, max-age=300" });
  });
};
