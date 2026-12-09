// Contract suite for IdentityPort (specs/001-vm-lifecycle/contracts/identity-port.md).
// Adapter-agnostic: the harness drives the provider side, the suite asserts on the port.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type IdentityPort, PortError } from "../../src/index.js";

/** What a provider sends back to the redirect URI, plus the state the port saved for it. */
export interface SignInResult {
  readonly callbackUrl: URL;
  readonly saved: string;
}

export type ContractUser = "operator" | "viewer" | "outsider-by-subject";

export interface IdentityContractHarness {
  /**
   * The port under test. It MUST be configured so that "operator" is an operator and neither
   * "viewer" nor "outsider-by-subject" is.
   */
  readonly port: IdentityPort;
  /** Runs a full sign-in at the provider for the named user and returns the callback. */
  signInAs(user: ContractUser): Promise<SignInResult>;
  /** Runs a sign-in whose provider response is faulty in the named way. */
  readonly tamper: {
    wrongAudience(): Promise<SignInResult>;
    expiredToken(): Promise<SignInResult>;
    wrongNonce(): Promise<SignInResult>;
  };
  cleanup(): Promise<void>;
}

export const expectForbidden = async (promise: Promise<unknown>): Promise<void> => {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe("Forbidden");
};

export const identityContract = (name: string, setup: () => Promise<IdentityContractHarness>) => {
  describe(`IdentityPort contract: ${name}`, () => {
    let h: IdentityContractHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h?.cleanup();
    });

    describe("valid round-trip", () => {
      it("returns subject, issuer, display name and groups", async () => {
        const { callbackUrl, saved } = await h.signInAs("operator");
        const identity = await h.port.completeSignIn(callbackUrl, saved);
        expect(identity.subject).not.toBe("");
        expect(identity.issuer).not.toBe("");
        expect(identity.displayName).not.toBe("");
        expect(identity.idToken).not.toBe("");
        expect(identity.groups.length).toBeGreaterThan(0);
        expect(h.port.isOperator(identity)).toBe(true);
      });

      it("returns an empty group list for a user without groups", async () => {
        const { callbackUrl, saved } = await h.signInAs("viewer");
        const identity = await h.port.completeSignIn(callbackUrl, saved);
        expect(identity.groups).toEqual([]);
      });

      it("builds a sign-out URL carrying the ID token hint when end-session is offered", async () => {
        const { callbackUrl, saved } = await h.signInAs("operator");
        const identity = await h.port.completeSignIn(callbackUrl, saved);
        const url = await h.port.signOutUrl(identity.idToken);
        if (h.port.capabilities().endSession) {
          expect(url).not.toBeNull();
          expect(new URL(url as string).searchParams.get("id_token_hint")).toBe(identity.idToken);
        } else {
          expect(url).toBeNull();
        }
      });
    });

    describe("refused sign-ins", () => {
      it("refuses a tampered state", async () => {
        const { callbackUrl, saved } = await h.signInAs("operator");
        const tampered = new URL(callbackUrl);
        tampered.searchParams.set("state", `${tampered.searchParams.get("state")}x`);
        await expectForbidden(h.port.completeSignIn(tampered, saved));
      });

      it("refuses a callback with no state", async () => {
        const { callbackUrl, saved } = await h.signInAs("operator");
        const stripped = new URL(callbackUrl);
        stripped.searchParams.delete("state");
        await expectForbidden(h.port.completeSignIn(stripped, saved));
      });

      it("refuses saved state that belongs to a different sign-in", async () => {
        const first = await h.signInAs("operator");
        const second = await h.signInAs("operator");
        await expectForbidden(h.port.completeSignIn(first.callbackUrl, second.saved));
      });

      it("refuses malformed saved state", async () => {
        const { callbackUrl } = await h.signInAs("operator");
        await expectForbidden(h.port.completeSignIn(callbackUrl, "not-json"));
      });

      it("refuses a replayed authorization code", async () => {
        const { callbackUrl, saved } = await h.signInAs("operator");
        await h.port.completeSignIn(callbackUrl, saved);
        await expectForbidden(h.port.completeSignIn(callbackUrl, saved));
      });

      it("refuses an ID token with the wrong nonce", async () => {
        const { callbackUrl, saved } = await h.tamper.wrongNonce();
        await expectForbidden(h.port.completeSignIn(callbackUrl, saved));
      });

      it("refuses an ID token for the wrong audience", async () => {
        const { callbackUrl, saved } = await h.tamper.wrongAudience();
        await expectForbidden(h.port.completeSignIn(callbackUrl, saved));
      });

      it("refuses an expired ID token", async () => {
        const { callbackUrl, saved } = await h.tamper.expiredToken();
        await expectForbidden(h.port.completeSignIn(callbackUrl, saved));
      });

      it("does not leak token contents in the error message", async () => {
        const { callbackUrl, saved } = await h.tamper.wrongAudience();
        const err = await h.port.completeSignIn(callbackUrl, saved).then(
          () => undefined,
          (e: unknown) => e,
        );
        expect((err as PortError).message).not.toMatch(/eyJ/);
      });
    });

    describe("operator rule", () => {
      it("refuses operator status for a signed-in user without groups", async () => {
        const { callbackUrl, saved } = await h.signInAs("viewer");
        const identity = await h.port.completeSignIn(callbackUrl, saved);
        expect(h.port.isOperator(identity)).toBe(false);
      });

      it("refuses operator status for a user outside the group and the allow-list", async () => {
        const { callbackUrl, saved } = await h.signInAs("outsider-by-subject");
        const identity = await h.port.completeSignIn(callbackUrl, saved);
        expect(h.port.isOperator(identity)).toBe(false);
      });
    });
  });
};
