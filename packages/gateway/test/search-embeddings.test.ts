import { describe, expect, it } from "vitest";
import { createEmbeddingsSearch, createFakeEmbed } from "../src/index.js";
import { embedContract, toolSearchContract } from "./contract/index.js";
import { SEARCH_EXPECTATIONS, SEARCH_TOOLS } from "./search-fixtures.js";

toolSearchContract("embeddings (fake embed port)", async () => ({
  create: () => createEmbeddingsSearch({ embed: createFakeEmbed() }).create(),
  adapter: "embeddings",
  ranksFixture: true,
}));

toolSearchContract("embeddings falling back to lexical", async () => {
  const embed = createFakeEmbed();
  embed.failing = true;
  return {
    create: () => createEmbeddingsSearch({ embed }).create(),
    adapter: "lexical",
    ranksFixture: true,
  };
});

embedContract("fake", async () => {
  const failing = createFakeEmbed();
  failing.failing = true;
  return { port: createFakeEmbed(), failing, cleanup: async () => undefined };
});

describe("embeddings adapter", () => {
  it("falls back to lexical for a query when the endpoint fails, and says so", async () => {
    const embed = createFakeEmbed();
    embed.failing = true;
    const port = createEmbeddingsSearch({ embed }).create();
    await port.index(SEARCH_TOOLS);
    const r = await port.search(SEARCH_EXPECTATIONS[0]?.query ?? "", 3);
    expect(r).toMatchObject({ adapter: "lexical", fallback: true });
    expect(r.hits[0]?.name).toBe(SEARCH_EXPECTATIONS[0]?.first);
  });

  it("recovers on the next query once the endpoint answers again", async () => {
    const embed = createFakeEmbed();
    const port = createEmbeddingsSearch({ embed }).create();
    await port.index(SEARCH_TOOLS);
    embed.failing = true;
    expect((await port.search("ticket", 3)).fallback).toBe(true);
    embed.failing = false;
    expect(await port.search("ticket", 3)).toMatchObject({
      adapter: "embeddings",
      fallback: false,
    });
  });

  it("embeds each tool once: vectors are cached by a hash of name, description and schema", async () => {
    const embed = createFakeEmbed();
    const provider = createEmbeddingsSearch({ embed });
    const a = provider.create();
    await a.index(SEARCH_TOOLS);
    await a.search("ticket", 3);
    const b = provider.create();
    await b.index(SEARCH_TOOLS);
    await b.search("wiki", 3);
    // First call: the query and every tool; second: the query alone.
    expect(embed.calls.map((c) => c.length)).toEqual([1 + SEARCH_TOOLS.length, 1]);
    // A changed description is a new vector.
    const changed = SEARCH_TOOLS.map((t, i) => (i === 0 ? { ...t, description: "changed" } : t));
    const c = provider.create();
    await c.index(changed);
    await c.search("wiki", 3);
    expect(embed.calls.at(-1)?.length).toBe(2);
  });

  it("falls back when the endpoint answers with the wrong number of vectors", async () => {
    const port = createEmbeddingsSearch({ embed: { embed: async () => [[1, 0]] } }).create();
    await port.index(SEARCH_TOOLS);
    expect(await port.search("ticket", 3)).toMatchObject({ adapter: "lexical", fallback: true });
  });
});
