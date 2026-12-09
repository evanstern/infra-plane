import {
  type ContractUser,
  type IdentityContractHarness,
  identityContract,
  type SignInResult,
} from "@infra-plane/core/test/contract";
import {
  FAKE_OPERATOR_GROUP,
  FAKE_USERS,
  type FakeIssuer,
  startFakeIssuer,
} from "@infra-plane/identity-fake";
import { describe, expect, it } from "vitest";
import { createOidcIdentity } from "../src/index.js";

const CLIENT_ID = "infra-plane-test";
const CLIENT_SECRET = "test-secret";
const REDIRECT_URI = "http://127.0.0.1:3000/auth/callback";

const hints: Record<ContractUser, string> = {
  operator: "operator@example.internal",
  viewer: "viewer@example.internal",
  "outsider-by-subject": "outsider@example.internal",
};

const start = async (operator: {
  operatorGroup?: string;
  operatorSubjects?: string[];
}): Promise<{ issuer: FakeIssuer; harness: IdentityContractHarness }> => {
  const issuer = await startFakeIssuer({
    testHooks: true,
    clients: [{ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, redirectUris: [REDIRECT_URI] }],
  });
  const port = await createOidcIdentity({
    issuerUrl: issuer.issuer,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    redirectUri: REDIRECT_URI,
    allowInsecureHttp: true,
    ...operator,
  });
  // Drives the browser's part of the flow: follow the authorize redirect and keep the callback.
  const run = async (hint: string, fakeMode?: string): Promise<SignInResult> => {
    const { redirectUrl, saved } = await port.beginSignIn("/vms");
    const url = new URL(redirectUrl);
    url.searchParams.set("login_hint", hint);
    if (fakeMode) url.searchParams.set("fake_mode", fakeMode);
    const res = await fetch(url, { redirect: "manual" });
    expect(res.status).toBe(302);
    return { callbackUrl: new URL(res.headers.get("location") ?? ""), saved };
  };
  const operatorHint = hints.operator;
  return {
    issuer,
    harness: {
      port,
      signInAs: (user) => run(hints[user]),
      tamper: {
        wrongAudience: () => run(operatorHint, "wrong_audience"),
        expiredToken: () => run(operatorHint, "expired"),
        wrongNonce: () => run(operatorHint, "wrong_nonce"),
      },
      cleanup: () => issuer.close(),
    },
  };
};

identityContract("openid-client against the fake issuer (operator group)", async () => {
  const { harness } = await start({ operatorGroup: FAKE_OPERATOR_GROUP });
  return harness;
});

identityContract("openid-client against the fake issuer (subject allow-list)", async () => {
  const { harness } = await start({
    operatorSubjects: [FAKE_USERS["operator@example.internal"]?.sub ?? ""],
  });
  return harness;
});

describe("createOidcIdentity", () => {
  it("rejects when neither an operator group nor an operator subject is set", async () => {
    const issuer = await startFakeIssuer({ clients: [] });
    try {
      await expect(
        createOidcIdentity({
          issuerUrl: issuer.issuer,
          clientId: CLIENT_ID,
          clientSecret: CLIENT_SECRET,
          redirectUri: REDIRECT_URI,
          allowInsecureHttp: true,
        }),
      ).rejects.toThrow(/operator/i);
    } finally {
      await issuer.close();
    }
  });

  it("uses PKCE S256, state and nonce on the authorization URL, and exposes capabilities", async () => {
    const { issuer, harness } = await start({ operatorGroup: FAKE_OPERATOR_GROUP });
    try {
      const { redirectUrl, saved } = await harness.port.beginSignIn("/x");
      const q = new URL(redirectUrl).searchParams;
      expect(q.get("code_challenge_method")).toBe("S256");
      expect(q.get("state")).toBeTruthy();
      expect(q.get("nonce")).toBeTruthy();
      expect(q.get("response_type")).toBe("code");
      expect(JSON.parse(saved)).toMatchObject({ returnTo: "/x", state: q.get("state") });
      expect(harness.port.capabilities()).toEqual({ endSession: true, groupsClaim: true });
    } finally {
      await issuer.close();
    }
  });
});
