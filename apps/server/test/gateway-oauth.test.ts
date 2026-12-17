// Spec 180 T002 and T003: OAuth callers beside agent keys, the RFC 9728 metadata, and the 401
// challenge. Keys are generated here and served by a local JWKS server; nothing leaves the machine.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Hono } from "hono";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { createAgentKeyCallerAuth } from "../src/gateway-caller-auth.js";
import {
  buildCallerAuth,
  buildResourceUrls,
  mountProtectedResourceMetadata,
} from "../src/gateway-oauth.js";
import { rpc, setup178 } from "./gateway-178-support.js";

const base: Env = {
  IP_PUBLIC_URL: "https://gateway.example.internal",
  IP_DATABASE_URL: "postgres://ip:ip-db-pass@db.example.internal/ip",
  IP_SESSION_SECRET: "s3cr3t-value-that-is-long-enough-123456",
  IP_OIDC_ISSUER: "https://id.example.internal",
  IP_OIDC_CLIENT_ID: "infra-plane",
  IP_OIDC_CLIENT_SECRET: "client-secret-value",
  IP_OIDC_OPERATOR_GROUP: "ops",
  IP_HYPERVISOR: "fake",
};
const ISSUER = "https://auth.example.internal/realms/demo";
const NOW = new Date("2026-12-17T12:00:00.000Z");
const nowSec = Math.floor(NOW.getTime() / 1000);

const servers: Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await new Promise<void>((r) => s.close(() => r()));
});

const issuerKit = async () => {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "ES256", use: "sig" };
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const jwksUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/jwks`;
  const sign = (claims: Record<string, unknown> = {}, aud = "https://gateway.example.internal") =>
    new SignJWT({ azp: "client-1", mcp_upstreams: ["demo"], ...claims })
      .setProtectedHeader({ alg: "ES256", kid: "k1" })
      .setSubject("user-1")
      .setIssuer(ISSUER)
      .setAudience(aud)
      .setIssuedAt(nowSec)
      .setExpirationTime(nowSec + 300)
      .sign(privateKey);
  return { jwksUrl, sign };
};

const oauthEnv = (extra: Env = {}): Env => ({
  ...base,
  IP_GATEWAY_OAUTH: "on",
  IP_GATEWAY_OAUTH_ISSUER: ISSUER,
  ...extra,
});

const problems = (env: Env): string => {
  try {
    loadConfig(env);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("IP_GATEWAY_OAUTH configuration", () => {
  it("is off by default and builds nothing", () => {
    const config = loadConfig(base);
    expect(config.gatewayOAuth.enabled).toBe(false);
    expect(buildResourceUrls(config)).toBeUndefined();
  });

  it("when on, needs the issuer and defaults the audience to the public URL", () => {
    expect(problems({ ...base, IP_GATEWAY_OAUTH: "on" })).toContain(
      "IP_GATEWAY_OAUTH_ISSUER: is required when IP_GATEWAY_OAUTH=on (see docs/identity/oauth-callers.md)",
    );
    const c = loadConfig(oauthEnv({ IP_GATEWAY_OAUTH_SCOPES: "mcp:read, mcp:write" })).gatewayOAuth;
    expect(c).toMatchObject({
      enabled: true,
      issuer: ISSUER,
      audience: "https://gateway.example.internal",
      jwksUrl: null,
      upstreamsClaim: "mcp_upstreams",
      scopes: ["mcp:read", "mcp:write"],
    });
  });

  it("refuses its keys while off, a non-URL, plain http in production and a bad claim name", () => {
    expect(problems({ ...base, IP_GATEWAY_OAUTH_ISSUER: ISSUER })).toContain(
      'IP_GATEWAY_OAUTH_ISSUER: is set but IP_GATEWAY_OAUTH is not "on" (see docs/identity/oauth-callers.md)',
    );
    expect(problems(oauthEnv({ IP_GATEWAY_OAUTH_JWKS_URL: "nope" }))).toContain(
      "IP_GATEWAY_OAUTH_JWKS_URL: must be an http(s) URL (see docs/identity/oauth-callers.md)",
    );
    expect(
      problems(
        oauthEnv({
          IP_GATEWAY_OAUTH_ISSUER: "http://auth.example.internal",
          NODE_ENV: "production",
        }),
      ),
    ).toContain("must be an https URL when NODE_ENV=production");
    expect(problems(oauthEnv({ IP_GATEWAY_OAUTH_UPSTREAMS_CLAIM: "has space" }))).toContain(
      "IP_GATEWAY_OAUTH_UPSTREAMS_CLAIM: must be a claim name",
    );
  });
});

describe("OAuth callers through the relay", () => {
  const build = async () => {
    const { jwksUrl, sign } = await issuerKit();
    const config = loadConfig(oauthEnv({ IP_GATEWAY_OAUTH_JWKS_URL: jwksUrl }));
    const resources = buildResourceUrls(config);
    const t = await setup178({
      callerAuth: (agent) => buildCallerAuth(config, agent, { clock: () => NOW }),
      ...(resources ? { gateway: { resources } } : {}),
    });
    return { sign, t };
  };
  const list = rpc(1, "tools/list");

  it("builds the endpoint URLs the relay uses", () => {
    const urls = buildResourceUrls(loadConfig(oauthEnv()));
    expect(urls?.resourceUrl({ upstream: "demo" })).toBe(
      "https://gateway.example.internal/mcp/gateway/demo",
    );
    expect(urls?.metadataUrl({ bundle: "ops" })).toBe(
      "https://gateway.example.internal/.well-known/oauth-protected-resource/mcp/gateway/bundle/ops",
    );
  });

  it("an OAuth client reaches the upstreams its claim lists, and agent keys still work", async () => {
    const { sign, t } = await build();
    const ok = await t.call(list, { key: await sign() });
    expect(ok.status).toBe(200);
    const other = await t.call(list, { key: await sign(), upstream: "wiki" });
    expect(other.status).toBe(403);
    expect((await t.call(list)).status).toBe(200); // the agent key of the harness
    const e = (await t.entries()).filter((x) => x.actor.kind === "agent");
    expect(e.some((x) => x.actor.kind === "agent" && x.actor.keyId === "oauth:user-1")).toBe(true);
  });

  it("a claim that lists nothing reaches nothing", async () => {
    const { sign, t } = await build();
    const r = await t.call(list, { key: await sign({ mcp_upstreams: [] }) });
    expect(r.status).toBe(403);
  });

  it("a wrong audience, an unsigned token and a stray bearer get 401 naming the metadata", async () => {
    const { sign, t } = await build();
    const meta =
      'resource_metadata="https://gateway.example.internal/.well-known/oauth-protected-resource/mcp/gateway/demo"';
    const wrongAud = await t.call(list, {
      key: await sign({}, "https://elsewhere.example.internal"),
    });
    expect(wrongAud.status).toBe(401);
    expect(wrongAud.headers["www-authenticate"]).toBe(`Bearer ${meta}, error="invalid_token"`);
    const stray = await t.call(list, { key: "not-a-token" });
    expect(stray.status).toBe(401);
    const missing = await t.gateway.handle({
      httpMethod: "POST",
      authorization: undefined,
      hasSessionCookie: false,
      upstream: "demo",
      body: list,
    });
    expect(missing.headers["www-authenticate"]).toBe(`Bearer ${meta}`);
    const bundle = await t.gateway.handle({
      httpMethod: "POST",
      authorization: undefined,
      hasSessionCookie: false,
      upstream: "",
      bundle: "ops",
      body: list,
    });
    expect(bundle.headers["www-authenticate"]).toContain("/mcp/gateway/bundle/ops");
  });

  it("the endpoint's own URL is a valid audience, another endpoint's is not", async () => {
    const { sign, t } = await build();
    const mine = await sign({}, "https://gateway.example.internal/mcp/gateway/demo");
    expect((await t.call(list, { key: mine })).status).toBe(200);
    expect((await t.call(list, { key: mine, upstream: "wiki" })).status).toBe(401);
  });

  it("with OAuth off, a 401 stays a bare challenge", async () => {
    const t = await setup178();
    const r = await t.gateway.handle({
      httpMethod: "POST",
      authorization: undefined,
      hasSessionCookie: false,
      upstream: "demo",
      body: list,
    });
    expect(r.headers["www-authenticate"]).toBe("Bearer");
  });
});

describe("protected-resource metadata", () => {
  const app = (env: Env) => {
    const a = new Hono();
    mountProtectedResourceMetadata(a, loadConfig(env));
    return a;
  };

  it("serves the root and each endpoint when on", async () => {
    const a = app(oauthEnv({ IP_GATEWAY_OAUTH_SCOPES: "mcp:read" }));
    const root = await a.request("/.well-known/oauth-protected-resource");
    expect(root.status).toBe(200);
    expect(await root.json()).toEqual({
      resource: "https://gateway.example.internal",
      authorization_servers: [ISSUER],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp:read"],
    });
    const up = await a.request("/.well-known/oauth-protected-resource/mcp/gateway/demo");
    expect(await up.json()).toMatchObject({
      resource: "https://gateway.example.internal/mcp/gateway/demo",
      authorization_servers: [ISSUER],
    });
    const bundle = await a.request("/.well-known/oauth-protected-resource/mcp/gateway/bundle/ops");
    expect(await bundle.json()).toMatchObject({
      resource: "https://gateway.example.internal/mcp/gateway/bundle/ops",
    });
    expect(
      (await a.request("/.well-known/oauth-protected-resource/mcp/gateway/Bad_Name")).status,
    ).toBe(404);
  });

  it("is absent when off", async () => {
    const a = app(base);
    expect((await a.request("/.well-known/oauth-protected-resource")).status).toBe(404);
    expect((await a.request("/.well-known/oauth-protected-resource/mcp/gateway/demo")).status).toBe(
      404,
    );
  });
});
