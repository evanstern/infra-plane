// The OpenAI-compatible embeddings client for the gateway's tool search (spec 178 D2): POSTs
// `{ model, input }` to `<url>/v1/embeddings` (a local model server such as Ollama, or a router)
// and reads `data[].embedding`. The key is named by an environment variable and read at the moment
// of a call; it appears in no error, URL or log line, and neither does any text sent for embedding.
import type { GatewayEmbedPort } from "@infra-plane/gateway";

export interface OpenAiEmbedOptions {
  /** The server's base URL, with or without a trailing `/v1`. */
  readonly url: string;
  readonly model: string;
  /** The name of the environment variable holding the key; absent: no Authorization header. */
  readonly keyEnv?: string;
  /** Reads a variable by name. Default: process.env. */
  readonly readEnv?: (name: string) => string | undefined;
  readonly timeoutMs?: number;
  /** Injected for tests; default: the global `fetch`. */
  readonly fetch?: typeof fetch;
}

/** The largest reply read (characters of text). */
export const MAX_EMBED_REPLY_CHARS = 32 * 1024 * 1024;
export const DEFAULT_EMBED_TIMEOUT_MS = 10_000;

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** `<url>/v1/embeddings`, whether or not the base already ends in `/v1`. */
export const embeddingsUrl = (base: string): string => {
  const trimmed = base.replace(/\/+$/, "");
  return /\/v1$/.test(trimmed) ? `${trimmed}/embeddings` : `${trimmed}/v1/embeddings`;
};

export const createOpenAiEmbed = (opts: OpenAiEmbedOptions): GatewayEmbedPort => {
  const doFetch = opts.fetch ?? fetch;
  const readEnv = opts.readEnv ?? ((n: string) => process.env[n]);
  const endpoint = embeddingsUrl(opts.url);
  return {
    async embed(texts) {
      if (texts.length === 0) return [];
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (opts.keyEnv !== undefined) {
        const key = readEnv(opts.keyEnv);
        if (key === undefined || key === "") {
          throw new Error(`the embedding key variable ${opts.keyEnv} is not set`);
        }
        headers.authorization = `Bearer ${key}`;
      }
      let res: Response;
      try {
        res = await doFetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify({ model: opts.model, input: texts }),
          signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_EMBED_TIMEOUT_MS),
        });
      } catch {
        throw new Error("the embedding endpoint could not be reached");
      }
      if (!res.ok) throw new Error(`the embedding endpoint answered ${res.status}`);
      const text = await res.text();
      if (text.length > MAX_EMBED_REPLY_CHARS) throw new Error("the embedding reply is too large");
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        throw new Error("the embedding reply is not JSON");
      }
      const data = isObject(body) && Array.isArray(body.data) ? body.data : null;
      if (data === null || data.length !== texts.length) {
        throw new Error("the embedding reply does not hold one vector per text");
      }
      const out: (readonly number[])[] = new Array(texts.length);
      for (const item of data) {
        const index = isObject(item) && typeof item.index === "number" ? item.index : -1;
        const vec = isObject(item) ? item.embedding : undefined;
        if (
          index < 0 ||
          index >= texts.length ||
          !Array.isArray(vec) ||
          vec.length === 0 ||
          !vec.every((n) => typeof n === "number" && Number.isFinite(n))
        ) {
          throw new Error("the embedding reply holds an unusable vector");
        }
        out[index] = vec as number[];
      }
      if (out.some((v) => v === undefined)) {
        throw new Error("the embedding reply is missing a vector");
      }
      return out;
    },
  };
};
