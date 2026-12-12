// Contract suite for HostFactsPort (ADR-0029, spec 048). A case whose harness hook is omitted is
// skipped.
import { hostFactsSchema } from "@infra-plane/contracts";
import { afterAll, describe, expect, it } from "vitest";
import {
  type HostErrorWord,
  type HostFactsPort,
  type HostTarget,
  isHostFactsError,
} from "../../src/index.js";

export interface HostFactsHarness {
  readonly port: HostFactsPort;
  /** A target whose collection succeeds. */
  readonly good: HostTarget;
  /** A target whose collection fails, and the word it must fail with. */
  readonly failing?: { readonly target: HostTarget; readonly word: HostErrorWord };
  cleanup(): Promise<void>;
}

export const hostFactsContract = (name: string, build: () => Promise<HostFactsHarness>): void => {
  describe(`HostFactsPort contract: ${name}`, () => {
    let h: HostFactsHarness | undefined;
    const harness = async (): Promise<HostFactsHarness> => {
      h ??= await build();
      return h;
    };
    afterAll(async () => {
      await h?.cleanup();
    });

    it("lists targets placed on inventory entities", async () => {
      const { port, good } = await harness();
      const targets = port.targets();
      expect(targets.length).toBeGreaterThan(0);
      expect(targets.map((t) => t.entity)).toContain(good.entity);
    });

    it("collects facts that satisfy the schema and name the target's entity", async () => {
      const { port, good } = await harness();
      const facts = await port.collect(good, new Date(Date.now() + 30_000));
      expect(hostFactsSchema.parse(facts).entity).toBe(good.entity);
    });

    it("fails with a timeout when the deadline is already past", async () => {
      const { port, good } = await harness();
      const err = await port.collect(good, new Date(Date.now() - 1)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isHostFactsError(err, "timeout")).toBe(true);
    });

    it("fails with exactly one word", async () => {
      const { port, failing } = await harness();
      if (!failing) return;
      const err = await port.collect(failing.target, new Date(Date.now() + 30_000)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isHostFactsError(err, failing.word)).toBe(true);
    });
  });
};
