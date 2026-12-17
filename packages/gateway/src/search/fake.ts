// The fake tool-search adapter (spec 178 D2), for tests and the demo: deterministic. A tool matches
// when any word of the query appears in its name or description; matches come back in name order.
import type { SearchableTool, ToolSearchProvider } from "../ports/tool-search.js";
import { tokenize } from "./lexical.js";

export const createFakeSearch = (): ToolSearchProvider => ({
  adapter: "fake",
  create() {
    let tools: readonly SearchableTool[] = [];
    return {
      async index(next) {
        tools = next;
      },
      async search(query, limit) {
        const words = new Set(tokenize(query));
        const hits = tools
          .filter((t) => {
            const text = new Set([...tokenize(t.name), ...tokenize(t.description)]);
            return [...words].some((w) => text.has(w));
          })
          .map((t) => t.name)
          .sort()
          .slice(0, Math.max(0, limit))
          .map((name) => ({ name, score: 1 }));
        return { hits, adapter: "fake" as const, fallback: false };
      },
    };
  },
});
