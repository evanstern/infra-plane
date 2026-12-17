// Contract suite for DelegationPort (spec 180 D3, D8). Every adapter runs it: a token with an id and
// an expiry inside the asked lifetime, a different token for a different actor or audience, no
// subject token in the result, and the two refusal codes with messages that hold no secret.
import { describe, expect, it } from "vitest";
import { isGatewayError } from "../../src/errors.js";
import type { DelegationPort, DelegationRequest } from "../../src/index.js";

export interface DelegationFailureCase {
  readonly name: string;
  /** Makes the adapter fail the next `request`, and says which code it must fail with. */
  readonly arrange: () => Promise<void>;
  readonly request: DelegationRequest;
  readonly code: "delegation.unavailable" | "delegation.refused";
}

export interface DelegationHarness {
  readonly port: DelegationPort;
  readonly request: DelegationRequest;
  /** The adapter's clock, for the expiry check. */
  readonly now: () => Date;
  readonly failures: readonly DelegationFailureCase[];
  /** Values (the subject token, a client secret, a key) that must never appear in an error. */
  readonly secrets: readonly string[];
  cleanup(): Promise<void>;
}

export const delegationContract = (name: string, setup: () => Promise<DelegationHarness>): void => {
  describe(`DelegationPort contract: ${name}`, () => {
    it("issues a token with an id and an expiry inside the asked lifetime", async () => {
      const h = await setup();
      const t = await h.port.exchange(h.request);
      expect(t.token.length).toBeGreaterThan(0);
      expect(t.tokenId.length).toBeGreaterThan(0);
      expect(t.tokenId).not.toBe(t.token);
      const left = Date.parse(t.expiresAt) - h.now().getTime();
      expect(left).toBeGreaterThan(0);
      expect(left).toBeLessThanOrEqual((h.request.ttlSeconds + 5) * 1000);
      await h.cleanup();
    });

    it("issues a different token for a different actor, and for another audience", async () => {
      const h = await setup();
      const a = await h.port.exchange(h.request);
      const b = await h.port.exchange({
        ...h.request,
        actor: { kind: "agent", id: `${h.request.actor.id}-other` },
      });
      const c = await h.port.exchange({ ...h.request, audience: `${h.request.audience}-other` });
      expect(new Set([a.token, b.token, c.token]).size).toBe(3);
      expect(new Set([a.tokenId, b.tokenId, c.tokenId]).size).toBe(3);
      await h.cleanup();
    });

    it("never hands the operator's own token back in the result", async () => {
      const h = await setup();
      const t = await h.port.exchange(h.request);
      for (const s of h.secrets) {
        expect(t.tokenId).not.toContain(s);
        expect(t.expiresAt).not.toContain(s);
      }
      await h.cleanup();
    });

    it("answers each failure with its code, and the message holds no secret", async () => {
      const h = await setup();
      for (const f of h.failures) {
        await f.arrange();
        const err = await h.port.exchange(f.request).then(
          () => null,
          (e: unknown) => e,
        );
        expect(isGatewayError(err), f.name).toBe(true);
        if (!isGatewayError(err)) continue;
        expect(err.code, f.name).toBe(f.code);
        for (const s of h.secrets) expect(err.message, f.name).not.toContain(s);
      }
      await h.cleanup();
    });
  });
};
