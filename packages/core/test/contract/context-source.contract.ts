// Contract suite for ContextSourcePort (specs/007-cited-qa/contracts/context-source-port.md).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ContextSourcePort } from "../../src/index.js";

export interface SourceContractHarness {
  readonly port: ContextSourcePort;
  /** A query that returns at least two hits. */
  readonly query: string;
  /** An id that does not exist. */
  readonly unknownId: string;
  /** Makes search and fetch stall past any deadline. The caller's abandonment is what the suite measures. */
  makeSlow(): void;
  cleanup(): Promise<void>;
}

const future = (ms: number) => new Date(Date.now() + ms);

/**
 * The caller side of rule 1: race a source call against the deadline and abandon it.
 * "timeout" means the deadline fired; "rejected" means the call failed first, which is
 * not an abandonment and fails the slow-source tests.
 */
export const withDeadline = async <T>(
  p: Promise<T>,
  deadline: Date,
): Promise<T | "timeout" | "rejected"> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), Math.max(0, deadline.getTime() - Date.now()));
  });
  try {
    return await Promise.race([p.catch(() => "rejected" as const), timeout]);
  } finally {
    clearTimeout(timer);
  }
};

export const contextSourceContract = (
  name: string,
  setup: () => Promise<SourceContractHarness>,
) => {
  describe(`ContextSourcePort contract: ${name}`, () => {
    let h: SourceContractHarness;
    let knownId = "";
    beforeAll(async () => {
      h = await setup();
      // Resolved before any test calls makeSlow, so the slow-fetch case has a real id.
      const [hit] = await h.port.search(h.query, future(2000));
      knownId = hit?.id ?? "";
    });
    afterAll(async () => {
      await h?.cleanup();
    });

    it("search ranks start at 1 and are contiguous", async () => {
      const hits = await h.port.search(h.query, future(2000));
      expect(hits.length).toBeGreaterThanOrEqual(2);
      hits.forEach((hit, i) => {
        expect(hit.rank).toBe(i + 1);
      });
    });

    it("fetch of a hit id returns an item whose ref.version is non-empty", async () => {
      const [hit] = await h.port.search(h.query, future(2000));
      expect(hit).toBeDefined();
      const item = await h.port.fetch((hit as { id: string }).id, future(2000));
      expect(item).not.toBeNull();
      expect(item?.ref.version).not.toBe("");
      expect(item?.ref.locator).not.toBe("");
    });

    it("fetch of an unknown id returns null", async () => {
      expect(await h.port.fetch(h.unknownId, future(2000))).toBeNull();
    });

    it("currentVersion of a fetched ref is the same version or an unknown with a reason", async () => {
      const [hit] = await h.port.search(h.query, future(2000));
      const item = await h.port.fetch((hit as { id: string }).id, future(2000));
      if (!item) throw new Error("expected an item");
      const cur = await h.port.currentVersion(item.ref, future(2000));
      if (cur.known) {
        expect(cur.version).toBe(item.ref.version);
      } else {
        expect(["unsupported", "gone", "unreachable"]).toContain(cur.reason);
      }
    });

    it("capabilities are stable, and currentVersion false implies unsupported", async () => {
      expect(h.port.capabilities()).toEqual(h.port.capabilities());
      if (!h.port.capabilities().currentVersion) {
        const [hit] = await h.port.search(h.query, future(2000));
        const item = await h.port.fetch((hit as { id: string }).id, future(2000));
        if (!item) throw new Error("expected an item");
        expect(await h.port.currentVersion(item.ref, future(2000))).toEqual({
          known: false,
          reason: "unsupported",
        });
      }
    });

    it("a slow source is abandoned by the caller within 200 ms of the deadline", async () => {
      h.makeSlow();
      const deadline = future(100);
      // The adapter gets a far deadline, so only a source that fails on its own can settle first.
      const adapterDeadline = future(30_000);
      const out = await withDeadline(h.port.search(h.query, adapterDeadline), deadline);
      const lateBy = Date.now() - deadline.getTime();
      expect(out).toBe("timeout");
      expect(lateBy).toBeLessThan(200);
    });

    it("a slow fetch is abandoned by the caller within 200 ms of the deadline", async () => {
      expect(knownId).not.toBe("");
      h.makeSlow();
      const deadline = future(100);
      // The adapter gets a far deadline, so only a source that fails on its own can settle first.
      const adapterDeadline = future(30_000);
      const out = await withDeadline(h.port.fetch(knownId, adapterDeadline), deadline);
      const lateBy = Date.now() - deadline.getTime();
      expect(out).toBe("timeout");
      expect(lateBy).toBeLessThan(200);
    });
  });
};
