import { describe, expect, it } from "vitest";
import { createFakeSearch, createLexicalSearch } from "../src/index.js";
import { toolSearchContract } from "./contract/index.js";
import { SEARCH_TOOLS } from "./search-fixtures.js";

toolSearchContract("lexical", async () => ({
  create: () => createLexicalSearch().create(),
  adapter: "lexical",
  ranksFixture: true,
}));

toolSearchContract("fake", async () => ({
  create: () => createFakeSearch().create(),
  adapter: "fake",
  ranksFixture: false,
}));

describe("lexical", () => {
  it("matches nothing for a word no tool has", async () => {
    const port = createLexicalSearch().create();
    await port.index(SEARCH_TOOLS);
    expect((await port.search("zzzqqqxxx", 10)).hits).toEqual([]);
  });

  it("splits camelCase and counts a name match above a description match", async () => {
    const port = createLexicalSearch().create();
    await port.index([
      { name: "a", description: "restart the server", inputSchema: null },
      { name: "restartServer", description: "x", inputSchema: null },
    ]);
    expect((await port.search("restart server", 2)).hits.map((h) => h.name)).toEqual([
      "restartServer",
      "a",
    ]);
  });
});
