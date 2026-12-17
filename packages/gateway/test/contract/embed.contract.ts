// Contract suite for GatewayEmbedPort (spec 178 D2): one vector per text, in order, the same size,
// the same text giving the same vector, and a throw when the endpoint cannot answer.
import { describe, expect, it } from "vitest";
import type { GatewayEmbedPort } from "../../src/index.js";

export interface EmbedHarness {
  readonly port: GatewayEmbedPort;
  /** A port over an endpoint that cannot answer. */
  readonly failing: GatewayEmbedPort;
  cleanup(): Promise<void>;
}

export const embedContract = (name: string, setup: () => Promise<EmbedHarness>): void => {
  describe(`GatewayEmbedPort contract: ${name}`, () => {
    it("returns one vector per text, in order, all the same size", async () => {
      const h = await setup();
      const v = await h.port.embed(["open a ticket", "processor load", "wiki page"]);
      expect(v).toHaveLength(3);
      const dims = v[0]?.length ?? 0;
      expect(dims).toBeGreaterThan(0);
      for (const x of v) {
        expect(x).toHaveLength(dims);
        expect(x.every((n) => Number.isFinite(n))).toBe(true);
      }
      await h.cleanup();
    });

    it("gives the same vector for the same text, and different ones for different texts", async () => {
      const h = await setup();
      const [a, b] = await h.port.embed(["open a ticket", "processor load"]);
      const [a2] = await h.port.embed(["open a ticket"]);
      expect(a2).toEqual(a);
      expect(b).not.toEqual(a);
      await h.cleanup();
    });

    it("answers an empty batch with no vectors", async () => {
      const h = await setup();
      expect(await h.port.embed([])).toEqual([]);
      await h.cleanup();
    });

    it("throws when the endpoint cannot answer, without the text in the error", async () => {
      const h = await setup();
      const err = await h.failing.embed(["super-secret-needle"]).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(Error);
      expect(String((err as Error).message)).not.toContain("super-secret-needle");
      await h.cleanup();
    });
  });
};
