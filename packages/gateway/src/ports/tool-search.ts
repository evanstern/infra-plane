// Tool search port (spec 178 D2): ranks the tools a caller may call against a free-text query. The
// gateway indexes the already Cedar-filtered tool set, then asks for the best matches, so a
// ranking can never reveal a tool the caller may not call. Adapters: `lexical` (BM25, no
// dependency), `embeddings` (cosine similarity over an embedding port, lexical fallback) and `fake`.
import type { ToolSearchAdapterName } from "@infra-plane/contracts";

/** One tool as it is indexed: the name the caller will use, its text and its input schema. */
export interface SearchableTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>> | null;
}

export interface ToolSearchHit {
  readonly name: string;
  /** Larger is better; only comparable within one result. */
  readonly score: number;
}

export interface ToolSearchResult {
  readonly hits: readonly ToolSearchHit[];
  /** The adapter that ranked the hits (`lexical` after an embeddings fallback). */
  readonly adapter: ToolSearchAdapterName;
  /** True when the configured adapter failed and a fallback ranked this query. */
  readonly fallback: boolean;
}

export interface ToolSearchPort {
  /** Replaces the indexed set. */
  index(tools: readonly SearchableTool[]): Promise<void>;
  /** At most `limit` indexed tools, best first; an empty or blank query matches nothing. */
  search(query: string, limit: number): Promise<ToolSearchResult>;
}

/** Makes one index per query: the indexed set differs per caller and endpoint. */
export interface ToolSearchProvider {
  readonly adapter: ToolSearchAdapterName;
  create(): ToolSearchPort;
}

/** The embedding endpoint the `embeddings` adapter asks (spec 178 D2); declared here, built elsewhere. */
export interface GatewayEmbedPort {
  /** One vector per text, in order. Throws when the endpoint cannot answer. */
  embed(texts: readonly string[]): Promise<readonly (readonly number[])[]>;
}
