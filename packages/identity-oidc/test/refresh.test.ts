// Spec 180 D7: the adapter hands a refresh token to the caller only when told to keep it, and can
// refresh it (the provider rotates it each time).

import { PortError } from "@infra-plane/core";
import { FAKE_USERS, type FakeIssuer, startFakeIssuer } from "@infra-plane/identity-fake";
import { describe, expect, it } from "vitest";
import { createOidcIdentity } from "../src/index.js";

const CLIENT_ID = "infra-plane-test";
const CLIENT_SECRET = "test-secret";
const REDIRECT_URI = "http://127.0.0.1:3000/auth/callback";

const signIn = async (keep: boolean) => {
  const issuer = await startFakeIssuer({
    refreshTokens: true,
    clients: [{ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, redirectUris: [REDIRECT_URI] }],
  });
  const port = await createOidcIdentity({
    issuerUrl: issuer.issuer,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    redirectUri: REDIRECT_URI,
    allowInsecureHttp: true,
    operatorSubjects: [FAKE_USERS["operator@example.internal"]?.sub ?? ""],
    keepRefreshToken: keep,
  });
  const { redirectUrl, saved } = await port.beginSignIn("/");
  const url = new URL(redirectUrl);
  url.searchParams.set("login_hint", "operator@example.internal");
  const res = await fetch(url, { redirect: "manual" });
  const identity = await port.completeSignIn(new URL(res.headers.get("location") ?? ""), saved);
  return { issuer, port, identity };
};

const close = (i: FakeIssuer) => i.close();

describe("refresh tokens in the OIDC adapter", () => {
  it("hands none over, and offers no refresh, unless told to keep them", async () => {
    const { issuer, port, identity } = await signIn(false);
    try {
      expect(identity.refreshToken).toBeUndefined();
      expect(port.refresh).toBeUndefined();
    } finally {
      await close(issuer);
    }
  });

  it("keeps the refresh token, refreshes it, and follows the provider's rotation", async () => {
    const { issuer, port, identity } = await signIn(true);
    try {
      expect(identity.refreshToken).toBeTruthy();
      const first = await port.refresh?.(identity.refreshToken ?? "");
      expect(first?.accessToken).toBeTruthy();
      expect(first?.idToken).toBeTruthy();
      expect(first?.expiresInSeconds).toBeGreaterThan(0);
      expect(first?.refreshToken).toBeTruthy();
      expect(first?.refreshToken).not.toBe(identity.refreshToken);
      // the old one is spent
      await expect(port.refresh?.(identity.refreshToken ?? "")).rejects.toMatchObject({
        code: "Forbidden",
      });
      const second = await port.refresh?.(first?.refreshToken ?? "");
      expect(second?.accessToken).toBeTruthy();
    } finally {
      await close(issuer);
    }
  });

  it("refuses a revoked token without echoing it, and reports an unreachable provider", async () => {
    const { issuer, port, identity } = await signIn(true);
    const token = identity.refreshToken ?? "";
    issuer.revokeRefreshTokens();
    const err = await port.refresh?.(token).catch((e) => e);
    expect(err).toBeInstanceOf(PortError);
    expect(err.code).toBe("Forbidden");
    expect(err.message).not.toContain(token);
    await close(issuer);
    await expect(port.refresh?.(token)).rejects.toMatchObject({ code: "Unreachable" });
  });
});
