import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gatewayCallerAuthContract } from "@infra-plane/gateway/test/contract";
import { exportJWK, generateKeyPair, type JWK, SignJWT } from "jose";
import { afterEach, describe, expect, it } from "vitest";
import { claimList, createOAuthCallerAuth } from "../src/index.js";

const ISSUER = "https://auth.example.internal/realms/demo";
const AUDIENCE = "https://gateway.example.internal";

interface Keys {
  readonly privateKey: CryptoKey;
  readonly jwk: JWK;
}

const newKey = async (kid: string): Promise<Keys> => {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig" };
  return { privateKey, jwk };
};

/** A local JWKS server whose key set the test can change; counts the fetches. */
const startJwks = async (initial: Keys[]) => {
  let keys = initial;
  let hits = 0;
  const server: Server = createServer((req, res) => {
    if (req.url === "/jwks") {
      hits++;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ keys: keys.map((k) => k.jwk) }));
    } else if (req.url === "/.well-known/openid-configuration") {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ issuer: ISSUER, jwks_uri: `${base}/jwks` }));
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    base,
    jwks: `${base}/jwks`,
    hits: () => hits,
    setKeys: (k: Keys[]) => {
      keys = k;
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
};

const NOW = new Date("2026-12-17T12:00:00Z");
const nowSec = Math.floor(NOW.getTime() / 1000);

const sign = (
  k: Keys,
  kid: string,
  claims: Record<string, unknown> = {},
  over: { iss?: string; aud?: string | string[]; exp?: number; nbf?: number } = {},
): Promise<string> => {
  let jwt = new SignJWT({ azp: "agent-client", mcp_upstreams: ["demo", "tickets"], ...claims })
    .setProtectedHeader({ alg: "ES256", kid })
    .setSubject("user-1")
    .setIssuer(over.iss ?? ISSUER)
    .setAudience(over.aud ?? AUDIENCE)
    .setIssuedAt(nowSec)
    .setExpirationTime(over.exp ?? nowSec + 300);
  if (over.nbf !== undefined) jwt = jwt.setNotBefore(over.nbf);
  return jwt.sign(k.privateKey);
};

const open: { close: () => Promise<void> }[] = [];
afterEach(async () => {
  for (const s of open.splice(0)) await s.close();
});

const setup = async (extra: Partial<Parameters<typeof createOAuthCallerAuth>[0]> = {}) => {
  const key = await newKey("k1");
  const srv = await startJwks([key]);
  open.push(srv);
  const port = createOAuthCallerAuth({
    issuer: ISSUER,
    audience: AUDIENCE,
    jwksUrl: srv.jwks,
    clock: () => NOW,
    ...extra,
  });
  return { key, srv, port };
};

gatewayCallerAuthContract("oauth", async () => {
  const key = await newKey("k1");
  const other = await newKey("k1");
  const srv = await startJwks([key]);
  const port = createOAuthCallerAuth({
    issuer: ISSUER,
    audience: AUDIENCE,
    jwksUrl: srv.jwks,
    clock: () => NOW,
  });
  return {
    port,
    valid: {
      authorization: `Bearer ${await sign(key, "k1")}`,
      caller: {
        id: "oauth:user-1",
        name: "OAuth client agent-client",
        upstreams: ["demo", "tickets"],
        via: "oauth",
        subject: "user-1",
      },
    },
    invalid: `Bearer ${await sign(other, "k1")}`,
    cleanup: srv.close,
  };
});

describe("oauth caller auth", () => {
  it("accepts a valid token and reads the upstreams from the claim", async () => {
    const { key, port } = await setup();
    const r = await port.authenticate(`Bearer ${await sign(key, "k1")}`);
    expect(r).toMatchObject({
      ok: true,
      caller: { subject: "user-1", upstreams: ["demo", "tickets"] },
    });
  });

  it("reads a space-separated claim, a custom claim name, and treats a missing claim as none", async () => {
    const { key, port } = await setup({ upstreamsClaim: "gw" });
    const spaced = await port.authenticate(
      `Bearer ${await sign(key, "k1", { gw: "a b  c", mcp_upstreams: ["x"] })}`,
    );
    expect(spaced).toMatchObject({ ok: true, caller: { upstreams: ["a", "b", "c"] } });
    const none = await port.authenticate(`Bearer ${await sign(key, "k1")}`);
    expect(none).toMatchObject({ ok: true, caller: { upstreams: [] } });
    expect(claimList(42)).toEqual([]);
  });

  it("refuses a wrong audience, a wrong issuer, an expired token and one not yet valid", async () => {
    const { key, port } = await setup();
    const bad = [
      await sign(key, "k1", {}, { aud: "https://elsewhere.example.internal" }),
      await sign(key, "k1", {}, { iss: "https://evil.example.internal" }),
      await sign(key, "k1", {}, { exp: nowSec - 120 }),
      await sign(key, "k1", {}, { nbf: nowSec + 600 }),
    ];
    for (const t of bad) {
      expect(await port.authenticate(`Bearer ${t}`)).toEqual({ ok: false, reason: "invalid" });
    }
  });

  it("allows 60 seconds of clock skew", async () => {
    const { key, port } = await setup();
    const t = await sign(key, "k1", {}, { exp: nowSec - 30 });
    expect((await port.authenticate(`Bearer ${t}`)).ok).toBe(true);
  });

  it("refuses a token with no expiry, an unsigned token and a non-JWT bearer", async () => {
    const { key, port } = await setup();
    const noExp = await new SignJWT({})
      .setProtectedHeader({ alg: "ES256", kid: "k1" })
      .setSubject("u")
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .sign(key.privateKey);
    expect((await port.authenticate(`Bearer ${noExp}`)).ok).toBe(false);
    const none = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(
      JSON.stringify({ sub: "u", iss: ISSUER, aud: AUDIENCE, exp: nowSec + 100 }),
    ).toString("base64url")}.`;
    expect((await port.authenticate(`Bearer ${none}`)).ok).toBe(false);
    expect((await port.authenticate("Bearer ipk_notajwt")).ok).toBe(false);
  });

  it("accepts the endpoint's own resource URL as the audience, and no other endpoint's", async () => {
    const { key, port } = await setup();
    const mine = `${AUDIENCE}/mcp/gateway/demo`;
    const t = await sign(key, "k1", {}, { aud: mine });
    expect((await port.authenticate(`Bearer ${t}`, { resource: mine })).ok).toBe(true);
    expect(
      (await port.authenticate(`Bearer ${t}`, { resource: `${AUDIENCE}/mcp/gateway/other` })).ok,
    ).toBe(false);
    expect((await port.authenticate(`Bearer ${t}`)).ok).toBe(false);
  });

  it("refetches the keys on an unknown kid, at most once a minute", async () => {
    const { key, srv, port } = await setup();
    expect((await port.authenticate(`Bearer ${await sign(key, "k1")}`)).ok).toBe(true);
    expect(srv.hits()).toBe(1);
    const rotated = await newKey("k2");
    srv.setKeys([key, rotated]);
    // the cooldown (60 s) is measured in real time by the key set: a fresh unknown kid inside it
    // does not refetch
    const t2 = await sign(rotated, "k2");
    expect((await port.authenticate(`Bearer ${t2}`)).ok).toBe(false);
    expect(srv.hits()).toBe(1);
  });

  it("fetches the keys after the cooldown when a new kid appears", async () => {
    const key = await newKey("k1");
    const rotated = await newKey("k2");
    const srv = await startJwks([key]);
    open.push(srv);
    // a first call with an unknown kid fetches once; the rotated key then appears and the next call
    // with the cooldown passed (a fresh adapter stands for it) finds it
    const a = createOAuthCallerAuth({
      issuer: ISSUER,
      audience: AUDIENCE,
      jwksUrl: srv.jwks,
      clock: () => NOW,
    });
    expect((await a.authenticate(`Bearer ${await sign(rotated, "k2")}`)).ok).toBe(false);
    srv.setKeys([key, rotated]);
    const b = createOAuthCallerAuth({
      issuer: ISSUER,
      audience: AUDIENCE,
      jwksUrl: srv.jwks,
      clock: () => NOW,
    });
    expect((await b.authenticate(`Bearer ${await sign(rotated, "k2")}`)).ok).toBe(true);
  });

  it("finds the keys through discovery when no JWKS URL is set", async () => {
    const key = await newKey("k1");
    const srv = await startJwks([key]);
    open.push(srv);
    const port = createOAuthCallerAuth({
      issuer: ISSUER,
      audience: AUDIENCE,
      clock: () => NOW,
      fetch: (input, init) => {
        const u = String(input);
        // the issuer is a placeholder name: route its discovery document to the local server
        return fetch(
          u.startsWith(ISSUER) ? `${srv.base}/.well-known/openid-configuration` : u,
          init,
        );
      },
    });
    expect((await port.authenticate(`Bearer ${await sign(key, "k1")}`)).ok).toBe(true);
  });

  it("refuses everything when the keys cannot be fetched, and never leaks the token", async () => {
    const key = await newKey("k1");
    const port = createOAuthCallerAuth({
      issuer: ISSUER,
      audience: AUDIENCE,
      jwksUrl: "http://127.0.0.1:1/jwks",
      clock: () => NOW,
    });
    const token = await sign(key, "k1");
    const r = await port.authenticate(`Bearer ${token}`);
    expect(r).toEqual({ ok: false, reason: "invalid" });
    expect(JSON.stringify(r)).not.toContain(token);
  });
});
