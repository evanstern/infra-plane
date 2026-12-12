// Fake host-facts adapter (ADR-0029): deterministic facts for tests and the demo. It never
// touches a host. A target may be made to fail with one of the five words.
import { createHash } from "node:crypto";
import {
  type HostErrorWord,
  type HostFacts,
  HostFactsError,
  type HostFactsPort,
  type HostTarget,
} from "@infra-plane/core";

/** The OpenSSH SHA-256 fingerprint of a made-up key body, so demo keys look like real ones. */
export const demoFingerprint = (seed: string): string =>
  `SHA256:${createHash("sha256").update(`demo-key:${seed}`).digest("base64").replace(/=+$/, "")}`;

/** What a fake host reports; `collectedAt` is set at collection time. */
export type FakeHostSeed = Omit<HostFacts, "collectedAt">;

export interface FakeHostFactsOptions {
  readonly hosts: readonly FakeHostSeed[];
  readonly clock?: () => Date;
}

export interface FakeHostFacts extends HostFactsPort {
  /** Makes every collection of the target fail with the word; null restores it. */
  setError(entity: string, word: HostErrorWord | null): void;
  /** Replaces what the target reports. */
  setFacts(seed: FakeHostSeed): void;
  /** What the target reports now, without a collection; undefined for an unknown target. */
  seedOf(entity: string): FakeHostSeed | undefined;
}

export const createFakeHostFacts = (opts: FakeHostFactsOptions): FakeHostFacts => {
  const clock = opts.clock ?? (() => new Date());
  const seeds = new Map(opts.hosts.map((h) => [h.entity, h]));
  const errors = new Map<string, HostErrorWord>();
  return {
    kind: "fake",
    targets: () => [...seeds.keys()].map((entity) => ({ entity })),
    setError(entity, word) {
      if (word === null) errors.delete(entity);
      else errors.set(entity, word);
    },
    setFacts(seed) {
      seeds.set(seed.entity, seed);
    },
    seedOf: (entity) => {
      const seed = seeds.get(entity);
      return seed ? structuredClone(seed) : undefined;
    },
    async collect(target: HostTarget, deadline: Date): Promise<HostFacts> {
      if (deadline.getTime() <= clock().getTime()) {
        throw new HostFactsError("timeout", "the collection did not finish before its deadline");
      }
      const seed = seeds.get(target.entity);
      if (!seed) throw new HostFactsError("unsupported", "the target is not configured");
      const word = errors.get(target.entity);
      if (word) throw new HostFactsError(word, `fake host set to fail: ${word}`);
      return structuredClone({ ...seed, collectedAt: clock().toISOString() });
    },
  };
};
