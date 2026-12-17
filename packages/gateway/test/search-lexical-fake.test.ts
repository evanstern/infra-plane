import { createFakeSearch, createLexicalSearch } from "../src/index.js";
import { toolSearchContract } from "./contract/index.js";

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
