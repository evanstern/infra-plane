// Contract suite for ToolSearchPort (spec 178 D2). Every adapter, the fake and the real ones, runs
// it. `ranksFixture` is off for the fake, whose order is by name, not by relevance.
import { describe, expect, it } from "vitest";
import type { ToolSearchPort } from "../../src/index.js";
import { SEARCH_EXPECTATIONS, SEARCH_TOOLS } from "../search-fixtures.js";

export interface ToolSearchHarness {
  create(): ToolSearchPort;
  /** The adapter name every result must carry. */
  readonly adapter: string;
  /** True when the adapter ranks by relevance (the fixture's expected tool comes first). */
  readonly ranksFixture: boolean;
}

export const toolSearchContract = (name: string, setup: () => Promise<ToolSearchHarness>): void => {
  describe(`ToolSearchPort contract: ${name}`, () => {
    it("returns at most `limit` hits, only from the indexed tools, best first", async () => {
      const h = await setup();
      const port = h.create();
      await port.index(SEARCH_TOOLS);
      const r = await port.search("page ticket tickets wiki host load", 3);
      expect(r.hits.length).toBeGreaterThan(0);
      expect(r.hits.length).toBeLessThanOrEqual(3);
      const names = new Set(SEARCH_TOOLS.map((t) => t.name));
      for (const hit of r.hits) {
        expect(names.has(hit.name)).toBe(true);
        expect(Number.isFinite(hit.score)).toBe(true);
      }
      expect(new Set(r.hits.map((x) => x.name)).size).toBe(r.hits.length);
      const scores = r.hits.map((x) => x.score);
      expect([...scores].sort((a, b) => b - a)).toEqual(scores);
      expect(r.adapter).toBe(h.adapter);
    });

    it("matches nothing for a blank query, an unknown word or an empty index", async () => {
      const h = await setup();
      const port = h.create();
      await port.index(SEARCH_TOOLS);
      expect((await port.search("", 10)).hits).toEqual([]);
      expect((await port.search("   ", 10)).hits).toEqual([]);
      expect((await port.search("zzzqqqxxx", 10)).hits).toEqual([]);
      await port.index([]);
      expect((await port.search("ticket", 10)).hits).toEqual([]);
    });

    it("replaces the indexed set on each index call", async () => {
      const h = await setup();
      const port = h.create();
      await port.index(SEARCH_TOOLS);
      await port.index(SEARCH_TOOLS.filter((t) => t.name.startsWith("wiki")));
      const r = await port.search("ticket page", 10);
      expect(r.hits.every((x) => x.name.startsWith("wiki"))).toBe(true);
    });

    it("is deterministic for the same query", async () => {
      const h = await setup();
      const port = h.create();
      await port.index(SEARCH_TOOLS);
      const a = await port.search("wiki page", 10);
      const b = await port.search("wiki page", 10);
      expect(b.hits).toEqual(a.hits);
    });

    it("puts the expected tool first for each fixture query", async () => {
      const h = await setup();
      if (!h.ranksFixture) return;
      const port = h.create();
      await port.index(SEARCH_TOOLS);
      for (const e of SEARCH_EXPECTATIONS) {
        expect((await port.search(e.query, 10)).hits[0]?.name, e.query).toBe(e.first);
      }
    });

    it("never echoes the query in its result", async () => {
      const h = await setup();
      const port = h.create();
      await port.index(SEARCH_TOOLS);
      const q = "secret-needle-9f3a ticket";
      expect(JSON.stringify(await port.search(q, 10))).not.toContain("secret-needle");
    });
  });
};
