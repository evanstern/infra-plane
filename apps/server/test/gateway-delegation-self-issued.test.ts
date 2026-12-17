// Spec 180 T005: the self-issued adapter wired from config; its JWKS at /.well-known/jwks.json; an
// upstream verifying the token the relay sent.
import { generateKeyPairSync } from "node:crypto";
import { createDelegationBroker } from "@infra-plane/gateway";
import { Hono } from "hono";
import { createLocalJWKSet, type JSONWebKeySet, jwtVerify } from "jose";
import { describe, expect, it } from "vitest";
import { ConfigError, type Env, loadConfig } from "../src/config.js";
import { mountDelegationJwks } from "../src/gateway-oauth.js";
import { buildDelegationPorts } from "../src/gateway-wiring.js";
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
  IP_DELEGATION_ADAPTERS: "self-issued",
};
const PEM = generateKeyPairSync("ec", {
  namedCurve: "P-256",
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
}).privateKey;

const problems = (env: Env): string => {
  try {
    loadConfig({ ...base, ...env });
  } catch (err) {
    if (err instanceof ConfigError) return err.problems.join("\n");
    throw err;
  }
  throw new Error("expected ConfigError");
};

describe("self-issued configuration", () => {
  const doc = "docs/identity/delegation-self-issued.md";
  it("needs a key variable or the ephemeral demo key, never both", () => {
    expect(problems({})).toContain(
      `IP_DELEGATION_SIGNING_KEY_ENV: is required for the self-issued adapter`,
    );
    expect(
      problems({
        IP_DELEGATION_SIGNING_KEY: "ephemeral",
        IP_DELEGATION_SIGNING_KEY_ENV: "K",
        K: PEM,
      }),
    ).toContain("not allowed together");
    expect(problems({ IP_DELEGATION_SIGNING_KEY: "ephemeral", NODE_ENV: "production" })).toContain(
      `ephemeral is not allowed when NODE_ENV=production (see ${doc})`,
    );
  });

  it("checks the key by variable name without echoing it", () => {
    expect(problems({ IP_DELEGATION_SIGNING_KEY_ENV: "MISSING" })).toContain(
      `MISSING is not set (see ${doc})`,
    );
    const bad = problems({ IP_DELEGATION_SIGNING_KEY_ENV: "K", K: "not-a-pem-key-value" });
    expect(bad).toContain("must hold a PEM private key in PKCS#8 form");
    expect(bad).not.toContain("not-a-pem-key-value");
    const rsa = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    }).privateKey;
    expect(problems({ IP_DELEGATION_SIGNING_KEY_ENV: "K", K: rsa })).toContain("EC P-256");
  });

  it("refuses its keys while self-issued is off, and reads a valid setup", () => {
    expect(
      problems({ IP_DELEGATION_ADAPTERS: "fake", IP_DELEGATION_SIGNING_KEY: "ephemeral" }),
    ).toContain("is set but self-issued is not in IP_DELEGATION_ADAPTERS");
    const c = loadConfig({ ...base, IP_DELEGATION_SIGNING_KEY_ENV: "K", K: PEM });
    expect(c.delegation.selfIssued).toEqual({
      issuer: "https://gateway.example.internal",
      keyEnv: "K",
      ephemeral: false,
    });
    expect(JSON.stringify(c)).not.toContain("BEGIN PRIVATE KEY");
  });
});

describe("self-issued through the gateway", () => {
  const build = async () => {
    const config = loadConfig({ ...base, IP_DELEGATION_SIGNING_KEY_ENV: "K", K: PEM });
    const ports = buildDelegationPorts(config, {
      clock: () => new Date(),
      readEnv: (n) => (n === "K" ? PEM : undefined),
    });
    const broker = createDelegationBroker({ ports, clock: () => new Date() });
    const t = await setup178({
      demo: {
        policy: "all",
        delegation: {
          adapter: "self-issued",
          audience: "https://tickets.example.internal",
          scopes: ["read"],
        },
      },
      gateway: { delegation: broker },
    });
    return { t };
  };

  it("sends the upstream a JWT it can verify against the published JWKS, naming user and agent", async () => {
    const { t } = await build();
    const r = await t.call(rpc(1, "tools/call", { name: "echo", arguments: {} }));
    expect(r.status).toBe(200);
    const sent = t.demo.received.at(-1)?.target.headers.Authorization ?? "";
    const app = new Hono();
    mountDelegationJwks(app, t.gateway);
    const res = await app.request("/.well-known/jwks.json");
    expect(res.status).toBe(200);
    const jwks = createLocalJWKSet((await res.json()) as JSONWebKeySet);
    const { payload } = await jwtVerify(sent.replace(/^Bearer /, ""), jwks, {
      issuer: "https://gateway.example.internal",
      audience: "https://tickets.example.internal",
    });
    expect(payload).toMatchObject({ sub: "op", act: { sub: t.keys.both.key.id }, scope: "read" });
    const e = (await t.entries()).filter((x) => x.tool === "gateway.tools/call").at(-1);
    const target = e?.target as { delegation: { tokenId: string } } | undefined;
    expect(target?.delegation.tokenId).toBe(payload.jti);
  });

  it("serves no JWKS when no adapter signs its own tokens", async () => {
    const t = await setup178();
    const app = new Hono();
    mountDelegationJwks(app, t.gateway);
    expect((await app.request("/.well-known/jwks.json")).status).toBe(404);
  });
});
