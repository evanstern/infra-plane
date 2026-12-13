// Contract suite for RootSecretPort (spec 115). The harness names a ref that holds a known value
// and a ref that does not exist. No error message may contain the value.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PortError, type RootSecretPort, type RootSecretRef } from "../../src/index.js";

export interface RootSecretHarness {
  readonly source: RootSecretPort;
  readonly known: { readonly ref: RootSecretRef; readonly value: string };
  readonly missing: RootSecretRef;
  unreachable?(): RootSecretPort;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);

const errorOf = async (p: Promise<unknown>): Promise<PortError> => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PortError);
  return err as PortError;
};

export const rootSecretContract = (name: string, setup: () => Promise<RootSecretHarness>): void => {
  describe(`RootSecretPort contract: ${name}`, () => {
    let h: RootSecretHarness;
    beforeAll(async () => {
      h = await setup();
    });
    afterAll(async () => {
      await h.cleanup();
    });

    it("1. names itself", () => {
      expect(h.source.name.length).toBeGreaterThan(0);
    });

    it("2. reads the value of a known ref", async () => {
      expect(await h.source.read(h.known.ref, future(5000))).toBe(h.known.value);
    });

    it("3. throws NotFound for a ref it does not hold, without the value in the message", async () => {
      const err = await errorOf(h.source.read(h.missing, future(5000)));
      expect(err.code).toBe("NotFound");
      expect(err.message).not.toContain(h.known.value);
    });

    it("4. throws Unreachable for a deadline already past", async () => {
      const err = await errorOf(h.source.read(h.known.ref, new Date(Date.now() - 1000)));
      expect(err.code).toBe("Unreachable");
    });

    it("5. maps an unreachable backend to Unreachable", async (ctx) => {
      const make = h.unreachable;
      if (!make) return ctx.skip();
      const err = await errorOf(make().read(h.known.ref, future(3000)));
      expect(err.code).toBe("Unreachable");
      expect(err.message).not.toContain(h.known.value);
    });
  });
};
