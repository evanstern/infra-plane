// The lexical tool-search adapter (spec 178 D2): BM25 over a tool's name, description and
// parameter names. Pure TypeScript, no dependency. A name match counts triple.
import type { SearchableTool, ToolSearchPort, ToolSearchProvider } from "../ports/tool-search.js";

const K1 = 1.5;
const B = 0.75;
const NAME_WEIGHT = 3;

/** Lower-case words: splits on anything not a letter or digit, and on camelCase. */
export const tokenize = (text: string): string[] =>
  text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t !== "");

const paramNames = (schema: SearchableTool["inputSchema"]): string[] => {
  const props = schema?.properties;
  return props !== null && typeof props === "object" ? Object.keys(props) : [];
};

const termsOf = (tool: SearchableTool): string[] => {
  const name = tokenize(tool.name);
  const out: string[] = [];
  for (let i = 0; i < NAME_WEIGHT; i++) out.push(...name);
  out.push(...tokenize(tool.description));
  for (const p of paramNames(tool.inputSchema)) out.push(...tokenize(p));
  return out;
};

export const createLexicalIndex = (): ToolSearchPort & {
  rank(query: string, limit: number): { name: string; score: number }[];
} => {
  let docs: { name: string; tf: Map<string, number>; len: number }[] = [];
  let df = new Map<string, number>();
  let avg = 0;

  const rank = (query: string, limit: number) => {
    const q = [...new Set(tokenize(query))];
    if (q.length === 0 || docs.length === 0 || limit < 1) return [];
    const n = docs.length;
    const scored: { name: string; score: number }[] = [];
    for (const d of docs) {
      let score = 0;
      for (const term of q) {
        const f = d.tf.get(term) ?? 0;
        if (f === 0) continue;
        const idf = Math.log(1 + (n - (df.get(term) ?? 0) + 0.5) / ((df.get(term) ?? 0) + 0.5));
        score += (idf * f * (K1 + 1)) / (f + K1 * (1 - B + (B * d.len) / (avg || 1)));
      }
      if (score > 0) scored.push({ name: d.name, score });
    }
    scored.sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : 1));
    return scored.slice(0, limit);
  };

  return {
    rank,
    async index(tools) {
      docs = tools.map((t) => {
        const terms = termsOf(t);
        const tf = new Map<string, number>();
        for (const term of terms) tf.set(term, (tf.get(term) ?? 0) + 1);
        return { name: t.name, tf, len: terms.length };
      });
      df = new Map();
      for (const d of docs) for (const term of d.tf.keys()) df.set(term, (df.get(term) ?? 0) + 1);
      avg = docs.length === 0 ? 0 : docs.reduce((s, d) => s + d.len, 0) / docs.length;
    },
    async search(query, limit) {
      return { hits: rank(query, limit), adapter: "lexical", fallback: false };
    },
  };
};

export const createLexicalSearch = (): ToolSearchProvider => ({
  adapter: "lexical",
  create: createLexicalIndex,
});
