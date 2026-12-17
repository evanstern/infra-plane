import { generateKeyPairSync } from "node:crypto";
import { delegationContract } from "@infra-plane/gateway/test/contract";
import { createLocalJWKSet, decodeProtectedHeader, jwtVerify } from "jose";
import { describe, expect, it } from "vitest";
import { checkSigningKey, createSelfIssuedDelegation } from "../src/index.js";

const NOW = new Date("2026-12-17T12:00:00.000Z");
const ISSUER = "https://gateway.example.internal";
const request = {
  subject: { kind: "operator", id: "op-1", token: "operator-own-token-123" },
  actor: { kind: "agent", id: "key-1" },
  audience: "https://upstream.example.internal",
  scopes: ["read", "tickets:write"],
  ttlSeconds: 300,
} as const;

const pem = () =>
  generateKeyPairSync("ec", {
    namedCurve: "P-256",
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  }).privateKey;

delegationContract("self-issued", async () => {
  // the only way signing fails is a key or clock the library refuses: a broken clock stands for it
  let broken = false;
  const port = createSelfIssuedDelegation({
    issuer: ISSUER,
    clock: () => (broken ? new Date(Number.NaN) : NOW),
  });
  return {
    port,
    request,
    now: () => NOW,
    secrets: [request.subject.token],
    failures: [
      {
        name: "signing fails",
        arrange: async () => {
          broken = true;
        },
        request,
        code: "delegation.unavailable",
      },
    ],
    cleanup: async () => {},
  };
});

describe("self-issued delegation", () => {
  it("signs an ES256 JWT with iss, aud, sub, act, scope, jti, iat and exp that the JWKS verifies", async () => {
    const port = createSelfIssuedDelegation({
      issuer: ISSUER,
      privateKeyPem: pem(),
      clock: () => NOW,
    });
    const t = await port.exchange(request);
    const jwks = createLocalJWKSet(await port.publicKeys());
    const { payload, protectedHeader } = await jwtVerify(t.token, jwks, {
      issuer: ISSUER,
      audience: request.audience,
      currentDate: NOW,
    });
    expect(protectedHeader.alg).toBe("ES256");
    expect(protectedHeader.kid).toBe((await port.publicKeys()).keys[0]?.kid);
    expect(payload).toMatchObject({
      iss: ISSUER,
      aud: request.audience,
      sub: "op-1",
      act: { sub: "key-1" },
      scope: "read tickets:write",
      jti: t.tokenId,
      iat: 1_797_508_800,
      exp: 1_797_509_100,
    });
    expect(t.expiresAt).toBe("2026-12-17T12:05:00.000Z");
    // the operator's own token is not in the issued one
    expect(t.token).not.toContain(request.subject.token);
    expect(JSON.stringify(payload)).not.toContain(request.subject.token);
  });

  it("omits scope when none are asked, and a token fails after it expires", async () => {
    const port = createSelfIssuedDelegation({ issuer: ISSUER, clock: () => NOW });
    const t = await port.exchange({ ...request, scopes: [] });
    const jwks = createLocalJWKSet(await port.publicKeys());
    const { payload } = await jwtVerify(t.token, jwks, { currentDate: NOW });
    expect("scope" in payload).toBe(false);
    await expect(
      jwtVerify(t.token, jwks, { currentDate: new Date(NOW.getTime() + 301_000) }),
    ).rejects.toThrow();
  });

  it("publishes the public half only, with a kid that is the key's thumbprint", async () => {
    const port = createSelfIssuedDelegation({ issuer: ISSUER, privateKeyPem: pem() });
    const { keys } = await port.publicKeys();
    expect(keys).toHaveLength(1);
    expect(Object.keys(keys[0] ?? {}).sort()).toEqual([
      "alg",
      "crv",
      "kid",
      "kty",
      "use",
      "x",
      "y",
    ]);
    // the same PEM gives the same kid, so replicas that share the key agree
    const k = pem();
    const a = createSelfIssuedDelegation({ issuer: ISSUER, privateKeyPem: k });
    const b = createSelfIssuedDelegation({ issuer: ISSUER, privateKeyPem: k });
    expect((await a.publicKeys()).keys[0]?.kid).toBe((await b.publicKeys()).keys[0]?.kid);
    expect(decodeProtectedHeader((await a.exchange(request)).token).kid).toBe(
      (await a.publicKeys()).keys[0]?.kid,
    );
  });

  it("refuses a key that is not PKCS#8 EC P-256, without echoing it", () => {
    expect(() => checkSigningKey("not a key")).toThrow("not a PEM private key");
    const rsa = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    }).privateKey;
    expect(() => checkSigningKey(rsa)).toThrow("EC P-256");
    try {
      checkSigningKey(rsa);
    } catch (err) {
      expect(String(err)).not.toContain("BEGIN");
    }
  });
});
