// Contract suite for CredentialBrokerPort (spec 115). The harness names the request its adapter
// can serve and, optionally, a way to read the value the target holds, so the suite can prove the
// value never appears in the credential's id, JSON, string or inspect form. A case whose fixture
// the harness omits is skipped.
import { inspect } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type CredentialBrokerPort,
  type CredentialRequest,
  PortError,
  type PortErrorCode,
} from "../../src/index.js";

export interface CredentialBrokerHarness {
  readonly broker: CredentialBrokerPort;
  /** A request the adapter can serve. */
  readonly request: CredentialRequest;
  /** True for the static adapter: it does not mint, so lifetime and revoke cases do not apply. */
  readonly mints: boolean;
  /** A target that fixes the lifetime (GitHub: one hour) names it; the lifetime case allows that. */
  readonly fixedLifetimeSeconds?: number;
  unreachable?(): CredentialBrokerPort;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);

const expectPortError = async (p: Promise<unknown>, code: PortErrorCode): Promise<void> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  expect((err as PortError).code).toBe(code);
};

export const credentialBrokerContract = (
  name: string,
  setup: () => Promise<CredentialBrokerHarness>,
): void => {
  describe(`CredentialBrokerPort contract: ${name}`, () => {
    let h: CredentialBrokerHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("1. names itself and the kind it serves, and says whether it mints", () => {
      expect(h.broker.name.length).toBeGreaterThan(0);
      expect(h.broker.kind).toBe(h.request.target.kind);
      expect(h.broker.capabilities().mints).toBe(h.mints);
    });

    it("2. issues a credential with an id, the kind and a future expiry", async () => {
      const c = await h.broker.issue(h.request, future(10_000));
      try {
        expect(c.id.length).toBeGreaterThan(0);
        expect(c.kind).toBe(h.request.target.kind);
        expect(c.expiresAt.getTime()).toBeGreaterThan(Date.now());
        expect(c.reveal().length).toBeGreaterThan(0);
      } finally {
        await h.broker.revoke(c.id, future(10_000));
      }
    });

    it("3. never lets the value out through the credential's id, JSON, string or inspect form", async () => {
      const c = await h.broker.issue(h.request, future(10_000));
      try {
        const value = c.reveal();
        for (const shown of [
          c.id,
          JSON.stringify(c),
          String(c),
          inspect(c, { depth: 5 }),
          JSON.stringify({ wrapped: c }),
        ]) {
          expect(shown).not.toContain(value);
        }
        expect(JSON.parse(JSON.stringify(c))).toEqual({ id: c.id });
      } finally {
        await h.broker.revoke(c.id, future(10_000));
      }
    });

    it("4. gives a lifetime no longer than the one asked for, or the target's fixed one", async (ctx) => {
      if (!h.mints) return ctx.skip();
      const before = Date.now();
      const c = await h.broker.issue({ ...h.request, ttlSeconds: 120 }, future(10_000));
      try {
        // Whole seconds on the target's side: allow a second of rounding either way.
        const allowed = Math.max(120, h.fixedLifetimeSeconds ?? 0) * 1000;
        expect(c.expiresAt.getTime()).toBeLessThanOrEqual(before + allowed + 2_000);
        expect(c.expiresAt.getTime()).toBeGreaterThan(before);
      } finally {
        await h.broker.revoke(c.id, future(10_000));
      }
    });

    it("5. issues a different id and value each time", async (ctx) => {
      if (!h.mints) return ctx.skip();
      const a = await h.broker.issue(h.request, future(10_000));
      const b = await h.broker.issue(h.request, future(10_000));
      try {
        expect(a.id).not.toBe(b.id);
        expect(a.reveal()).not.toBe(b.reveal());
      } finally {
        await h.broker.revoke(a.id, future(10_000));
        await h.broker.revoke(b.id, future(10_000));
      }
    });

    it("6. revokes, and revoking again is not an error", async () => {
      const c = await h.broker.issue(h.request, future(10_000));
      await h.broker.revoke(c.id, future(10_000));
      await h.broker.revoke(c.id, future(10_000));
    });

    it("7. throws Unreachable for a deadline already past", async () => {
      await expectPortError(h.broker.issue(h.request, new Date(Date.now() - 1000)), "Unreachable");
    });

    it("8. maps an unreachable target to Unreachable", async (ctx) => {
      const make = h.unreachable;
      if (!make) return ctx.skip();
      await expectPortError(make().issue(h.request, future(3000)), "Unreachable");
    });
  });
};
