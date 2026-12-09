import { createRemoteJWKSet, jwtVerify } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type FakeIssuer, startFakeIssuer } from "../src/index.js";

describe("fake issuer", () => {
  let issuer: FakeIssuer;
  beforeAll(async () => {
    issuer = await startFakeIssuer({
      clients: [{ clientId: "c", clientSecret: "s", redirectUris: ["http://127.0.0.1/callback"] }],
    });
  });
  afterAll(async () => {
    await issuer.close();
  });

  it("serves discovery whose issuer matches its URL", async () => {
    const doc = (await (
      await fetch(`${issuer.issuer}/.well-known/openid-configuration`)
    ).json()) as {
      issuer: string;
      jwks_uri: string;
      code_challenge_methods_supported: string[];
    };
    expect(doc.issuer).toBe(issuer.issuer);
    expect(doc.code_challenge_methods_supported).toEqual(["S256"]);
    const jwks = (await (await fetch(doc.jwks_uri)).json()) as {
      keys: { alg: string; kid: string }[];
    };
    expect(jwks.keys[0]?.alg).toBe("RS256");
    expect(jwks.keys[0]?.kid).toBeTruthy();
  });

  it("rejects an authorize request for an unregistered redirect URI without redirecting", async () => {
    const url = new URL(`${issuer.issuer}/authorize`);
    url.searchParams.set("client_id", "c");
    url.searchParams.set("redirect_uri", "http://evil.example.internal/cb");
    const res = await fetch(url, { redirect: "manual" });
    expect(res.status).toBe(400);
  });

  it("signs tokens verifiable against its JWKS (full flow)", async () => {
    const verifier = "v".repeat(50);
    const { createHash } = await import("node:crypto");
    const auth = new URL(`${issuer.issuer}/authorize`);
    auth.searchParams.set("client_id", "c");
    auth.searchParams.set("redirect_uri", "http://127.0.0.1/callback");
    auth.searchParams.set("response_type", "code");
    auth.searchParams.set(
      "code_challenge",
      createHash("sha256").update(verifier).digest("base64url"),
    );
    auth.searchParams.set("code_challenge_method", "S256");
    auth.searchParams.set("login_hint", "operator@example.internal");
    auth.searchParams.set("nonce", "n1");
    const redirect = await fetch(auth, { redirect: "manual" });
    const code = new URL(redirect.headers.get("location") ?? "").searchParams.get("code") ?? "";
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: "http://127.0.0.1/callback",
      code_verifier: verifier,
      client_id: "c",
      client_secret: "s",
    });
    const token = await fetch(`${issuer.issuer}/token`, { method: "POST", body });
    const json = (await token.json()) as { id_token: string };
    const { payload } = await jwtVerify(
      json.id_token,
      createRemoteJWKSet(new URL(`${issuer.issuer}/jwks`)),
      { issuer: issuer.issuer, audience: "c" },
    );
    expect(payload.nonce).toBe("n1");
    expect(payload.groups).toEqual(["infra-plane-operators"]);
    const replay = await fetch(`${issuer.issuer}/token`, { method: "POST", body });
    expect(replay.status).toBe(400);
  });
});
