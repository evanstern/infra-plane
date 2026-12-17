// The knowledge tools (spec 120): the assistant searches the knowledge sources with a query it
// writes, and fetches one item. `knowledge_search` runs the answer path's retrieval (same sources,
// deadlines, fusion and per-source failure handling) and only navigates: it makes no citable chunk.
// `knowledge_fetch` returns one item's text and is the result that cites, as a document (spec 096
// `evidence.document`), so a note found this way keeps provenance `documented`. Live-state sources
// are not searched; they have their own tools. Source text is inside the untrusted envelope.
import { z } from "zod";
import { KNOWLEDGE_DEFAULT_LIMIT, KNOWLEDGE_MAX_LIMIT } from "../knowledge.js";
import { defineOperation } from "./registry.js";
import { type OperationContext, OperationRefusal } from "./types.js";
import { untrusted } from "./untrusted.js";

export const KNOWLEDGE_SEARCH_OPERATION_ID = "knowledge_search";
export const KNOWLEDGE_FETCH_OPERATION_ID = "knowledge_fetch";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const REQUIRES = { port: "knowledge", feature: "configured" } as const;

const knowledgeOf = ({ services }: OperationContext) => {
  const knowledge = services.knowledge;
  if (!knowledge || knowledge.names().length === 0) {
    throw new OperationRefusal("no knowledge source is configured", "unsupported");
  }
  return knowledge;
};

export const knowledgeSearch = defineOperation({
  id: KNOWLEDGE_SEARCH_OPERATION_ID,
  description:
    "Searches the configured knowledge sources (the notes, documents, history and MCP sources " +
    "the answer's own retrieval searches) with a query you write: names, synonyms, an entity's " +
    "id. Returns ranked hits (source, itemId, title, snippet) and the sources that failed or " +
    "timed out. Use it when the supplied notes do not answer the question, then read the best " +
    "hits with knowledge_fetch. Live state (VMs, backups, health, logs) is not searched here; " +
    "it has its own tools. A hit is not citable until you fetch it.",
  input: z.object({
    query: z.string().trim().min(1).max(500).describe("The search query."),
    sources: z
      .array(z.string().trim().min(1).max(100))
      .max(20)
      .optional()
      .describe("Names of configured knowledge sources to search; default every one."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(KNOWLEDGE_MAX_LIMIT)
      .optional()
      .describe(`How many hits at most; default ${KNOWLEDGE_DEFAULT_LIMIT}.`),
  }),
  effect: "read",
  hints: READ_ONLY,
  requires: REQUIRES,
  // Navigation only: a `document` hook that never cites, so a search makes no chunk.
  evidence: { target: () => "knowledge · search", document: () => null },
  audit: { target: (a) => ({ query: a.query }) },
  run: async (ctx, args) => {
    const knowledge = knowledgeOf(ctx);
    const known = knowledge.names();
    const unknown = (args.sources ?? []).filter((s) => !known.includes(s));
    if (unknown.length > 0) {
      throw new OperationRefusal(
        `no knowledge source is named ${unknown.join(", ")}; the sources are ${known.join(", ")}`,
        "not-found",
      );
    }
    const found = await knowledge.search(args.query, {
      ...(args.sources ? { sources: args.sources } : {}),
      ...(args.limit !== undefined ? { limit: args.limit } : {}),
      includeOptIn: ctx.actor.kind === "operator",
    });
    return {
      query: args.query,
      searched: found.searched,
      count: found.hits.length,
      hits: untrusted("knowledge", found.hits),
      failed: found.failed,
      timedOut: found.timedOut,
    };
  },
});

export const knowledgeFetch = defineOperation({
  id: KNOWLEDGE_FETCH_OPERATION_ID,
  description:
    "Fetches one item of a knowledge source by the source name and item id a knowledge_search " +
    "hit gave, and returns its text. An item you fetch can be cited; it is a note or document, " +
    "not live state.",
  input: z.object({
    source: z.string().trim().min(1).max(100).describe("The source's name, as a hit gave it."),
    itemId: z.string().min(1).max(1000).describe("The item id, as a hit gave it."),
  }),
  effect: "read",
  hints: READ_ONLY,
  requires: REQUIRES,
  evidence: {
    target: (a) => `${a.source} · ${a.itemId}`,
    document: (a, r) => {
      if (r.found !== true) return null;
      const item = r.item as {
        version: string;
        updatedAt: string;
        locator: string;
        content: { content: { title: string; text: string } };
      };
      return {
        source: a.source,
        itemId: a.itemId,
        title: item.content.content.title,
        version: item.version,
        updatedAt: item.updatedAt,
        locator: item.locator,
        // The unwrapped content, as the answer path gives it to the model.
        text: item.content.content.text,
      };
    },
  },
  audit: { target: (a) => ({ item: `${a.source}:${a.itemId}` }) },
  run: async (ctx, args) => {
    const knowledge = knowledgeOf(ctx);
    const got = await knowledge.fetch(args.source, args.itemId);
    if (!got) {
      throw new OperationRefusal(
        `no knowledge source is named ${args.source}; the sources are ${knowledge.names().join(", ")}`,
        "not-found",
      );
    }
    const { item } = got;
    if (!item && !got.timedOut && !got.failed) {
      throw new OperationRefusal(
        `${args.source} has no item ${args.itemId}; search again for its current id`,
        "not-found",
      );
    }
    return {
      source: args.source,
      itemId: args.itemId,
      found: item !== null,
      outcome: item ? "ok" : got.timedOut ? "timed-out" : "failed",
      item: item
        ? {
            version: item.ref.version,
            updatedAt: item.updatedAt.toISOString(),
            locator: item.ref.locator,
            content: untrusted(args.source, { title: item.title, text: item.content }),
          }
        : null,
    };
  },
});

export const knowledgeOperations = [knowledgeSearch, knowledgeFetch];
