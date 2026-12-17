// The embeddings tool-search adapter (spec 178 D2): cosine similarity between the query's vector and
// each tool's, from an OpenAI-compatible endpoint behind `GatewayEmbedPort`. A tool's vector is
// cached by a hash of its name, description and schema, so only new or changed tools are embedded.
// A failed embed call (or an answer of the wrong shape) falls back to the lexical ranking for that
// query and says so in the result, so the relay can audit `search.fallback`.
import { createHash } from "node:crypto";
import type {
  GatewayEmbedPort,
  SearchableTool,
  ToolSearchProvider,
  ToolSearchResult,
} from "../ports/tool-search.js";
import { canonicalJson } from "../util/canonical-json.js";
import { createLexicalIndex } from "./lexical.js";

export interface EmbeddingsSearchOptions {
  readonly embed: GatewayEmbedPort;
  /** The most vectors kept; the oldest go first. Default 5000. */
  readonly cacheMax?: number;
}

const hashOf = (t: SearchableTool): string =>
  createHash("sha256")
    .update(canonicalJson({ n: t.name, d: t.description, s: t.inputSchema }))
    .digest("hex");

const textOf = (t: SearchableTool): string => {
  const props = t.inputSchema?.properties;
  const params = props !== null && typeof props === "object" ? Object.keys(props).join(" ") : "";
  return `${t.name}\n${t.description}\n${params}`;
};

const cosine = (a: readonly number[], b: readonly number[]): number => {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na === 0 || nb === 0 ? 0 : dot / (Math.sqrt(na) * Math.sqrt(nb));
};

export const createEmbeddingsSearch = (opts: EmbeddingsSearchOptions): ToolSearchProvider => {
  const cache = new Map<string, readonly number[]>();
  const max = opts.cacheMax ?? 5000;
  const remember = (key: string, v: readonly number[]) => {
    cache.delete(key);
    cache.set(key, v);
    while (cache.size > max) {
      const oldest = cache.keys().next();
      if (oldest.done) break;
      cache.delete(oldest.value);
    }
  };

  return {
    adapter: "embeddings",
    create() {
      let tools: readonly SearchableTool[] = [];
      const lexical = createLexicalIndex();

      const viaEmbeddings = async (query: string, limit: number): Promise<ToolSearchResult> => {
        const keyed = tools.map((t) => ({ t, key: hashOf(t) }));
        const missing = keyed.filter((k) => !cache.has(k.key));
        const texts = [query, ...missing.map((m) => textOf(m.t))];
        const vectors = await opts.embed.embed(texts);
        if (vectors.length !== texts.length) throw new Error("embedding count mismatch");
        const dims = vectors[0]?.length ?? 0;
        if (dims === 0 || vectors.some((v) => v.length !== dims)) {
          throw new Error("embedding dimensions mismatch");
        }
        for (const [i, m] of missing.entries()) remember(m.key, vectors[i + 1] ?? []);
        const q = vectors[0] ?? [];
        const hits = keyed
          .map(({ t, key }) => {
            const v = cache.get(key);
            return { name: t.name, score: v && v.length === dims ? cosine(q, v) : 0 };
          })
          .filter((h) => h.score > 0)
          .sort((a, b) => b.score - a.score || (a.name < b.name ? -1 : 1))
          .slice(0, limit);
        return { hits, adapter: "embeddings", fallback: false };
      };

      return {
        async index(next) {
          tools = next;
          await lexical.index(next);
        },
        async search(query, limit) {
          if (query.trim() === "" || tools.length === 0 || limit < 1) {
            return { hits: [], adapter: "embeddings", fallback: false };
          }
          try {
            return await viaEmbeddings(query, limit);
          } catch {
            const r = await lexical.search(query, limit);
            return { ...r, fallback: true };
          }
        },
      };
    },
  };
};
