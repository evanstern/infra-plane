import type { MemoryPort } from "@infra-plane/core";
import { contextSourceContract } from "@infra-plane/core/test/contract";
import { createFakeMemory } from "@infra-plane/memory-fake";
import { describe, expect, it } from "vitest";
import { createMemorySource } from "../src/index.js";

const T0 = new Date("2026-12-17T10:00:00.000Z");
const at = (m: number): Date => new Date(T0.getTime() + m * 60_000);
const provenance = {
  proposer: { kind: "assistant" as const, id: "assistant" },
  auditSeqs: [],
  tainted: false,
  verdicts: [],
};
const deadline = new Date(Date.now() + 5_000);

const seed = async (port: MemoryPort, title: string, body: string, m: number) =>
  port.propose({ draft: { title, body, tags: ["t"] }, provenance, by: "s", at: at(m) });
const accept = (port: MemoryPort, id: string, expires: number) =>
  port.accept(id, { expectedVersion: 1, by: "operator:ada", at: at(1), expiresAt: at(expires) });

describe("source-memory", () => {
  it("SC1: a search over every state finds only the accepted note", async () => {
    const port = createFakeMemory();
    const pending = await seed(port, "Pending", "needle pending", 0);
    const dropped = await seed(port, "Dropped", "needle dropped", 1);
    const expired = await seed(port, "Expired", "needle expired", 2);
    const kept = await seed(port, "Kept", "needle kept", 3);
    await port.drop(dropped.id, { expectedVersion: 1, by: "x", at: at(4) });
    await accept(port, expired.id, 10);
    await accept(port, kept.id, 100_000);
    await port.expire(at(11), "system");
    const src = createMemorySource(port, { clock: () => at(20) });
    const hits = await src.search("needle", deadline);
    expect(hits.map((h) => h.id)).toEqual([kept.id]);
    for (const id of [pending.id, dropped.id, expired.id]) {
      expect(await src.fetch(id, deadline)).toBeNull();
    }
  });

  it("leaves out an accepted note past its expiry before the tick has run", async () => {
    const port = createFakeMemory();
    const n = await seed(port, "Soon", "needle soon", 0);
    await accept(port, n.id, 10);
    const src = createMemorySource(port, { clock: () => at(30) });
    expect(await src.search("needle", deadline)).toEqual([]);
    expect(await src.fetch(n.id, deadline)).toBeNull();
  });

  it("fetches an accepted note as a cited document at its version", async () => {
    const port = createFakeMemory();
    const n = await seed(port, "Kernel", "Restart the media stack after a kernel update.", 0);
    await accept(port, n.id, 100_000);
    const src = createMemorySource(port, {
      uiBaseUrl: "https://example.internal/",
      clock: () => at(5),
    });
    const item = await src.fetch(n.id, deadline);
    expect(item?.ref).toEqual({
      locator: `memory:${n.id}`,
      version: "2",
      url: `https://example.internal/memory?note=${n.id}`,
    });
    expect(item?.kind).toBe("document");
    expect(item?.content).toContain("Restart the media stack after a kernel update.");
    expect(await src.currentVersion(item?.ref as never, deadline)).toEqual({
      known: true,
      version: "2",
    });
  });

  it("says a citation is gone once the note is no longer accepted", async () => {
    const port = createFakeMemory();
    const n = await seed(port, "Back", "needle back", 0);
    const acc = await accept(port, n.id, 100_000);
    const src = createMemorySource(port, { clock: () => at(5) });
    const ref = (await src.fetch(n.id, deadline))?.ref;
    await port.undo(n.id, acc.undoToken ?? "", { by: "x", at: at(5), windowMs: 900_000 });
    expect(await src.currentVersion(ref as never, deadline)).toEqual({
      known: false,
      reason: "gone",
    });
    expect(
      await src.currentVersion({ locator: "other:1", version: "1", url: null }, deadline),
    ).toEqual({
      known: false,
      reason: "gone",
    });
  });

  it("ignores an id that is not a note id", async () => {
    const src = createMemorySource(createFakeMemory());
    expect(await src.fetch("../accepted/x", deadline)).toBeNull();
  });
});

contextSourceContract("source-memory", async () => {
  const port = createFakeMemory();
  for (const [i, t] of ["alpha one", "alpha two"].entries()) {
    const n = await seed(port, `Note ${i}`, t, i);
    await accept(port, n.id, 100_000_000);
  }
  let slow = false;
  const stall = (): Promise<void> => new Promise((r) => setTimeout(r, 1500));
  const src = createMemorySource(
    {
      search: async (q, l) => {
        if (slow) await stall();
        return port.search(q, l);
      },
      get: async (id) => {
        if (slow) await stall();
        return port.get(id);
      },
    },
    { clock: () => at(5) },
  );
  return {
    port: src,
    query: "alpha",
    unknownId: "01HZZZZZZZZZZZZZZZZZZZZZZZ",
    makeSlow() {
      slow = true;
    },
    async cleanup() {},
  };
});
