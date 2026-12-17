// A fake embedding endpoint (spec 178 D2), for tests and the demo: a deterministic bag-of-words
// vector, so texts that share words are closer. `failing` makes every call throw.
import { createHash } from "node:crypto";
import type { GatewayEmbedPort } from "../ports/tool-search.js";
import { tokenize } from "./lexical.js";

export const FAKE_EMBED_DIMENSIONS = 64;

/** The vector of one text: each word adds one to a bucket picked by its hash. */
export const fakeVector = (text: string): number[] => {
  const v = new Array<number>(FAKE_EMBED_DIMENSIONS).fill(0);
  for (const word of tokenize(text)) {
    const h = createHash("sha256").update(word).digest();
    const bucket = (h[0] ?? 0) % FAKE_EMBED_DIMENSIONS;
    v[bucket] = (v[bucket] ?? 0) + 1;
  }
  return v;
};

export interface FakeEmbed extends GatewayEmbedPort {
  /** Every batch of texts asked for. */
  readonly calls: (readonly string[])[];
  failing: boolean;
}

export const createFakeEmbed = (): FakeEmbed => {
  const calls: (readonly string[])[] = [];
  const port: FakeEmbed = {
    calls,
    failing: false,
    async embed(texts) {
      calls.push([...texts]);
      if (port.failing) throw new Error("the embedding endpoint is not available");
      return texts.map(fakeVector);
    },
  };
  return port;
};
