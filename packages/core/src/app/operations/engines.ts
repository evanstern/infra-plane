// Try a search on one context engine (spec 083 D6): two read operations over
// `ContextEngineService.trySearch` and `tryFetch`. One engine, one call, under that engine's own
// deadline; no routing, no fusion, no answer. They are the assistant's tools on an engine page
// and, with an engine configured, the same tools an agent key sees. The source text in a result
// (hit titles and snippets, fetched content) is inside the untrusted envelope (spec 053 D6).
import { ENGINE_ITEM_ID_MAX, ENGINE_QUERY_MAX } from "@infra-plane/contracts";
import { z } from "zod";
import { defineOperation } from "./registry.js";
import { type OperationContext, OperationRefusal } from "./types.js";
import { untrusted } from "./untrusted.js";

export const SEARCH_ENGINE_OPERATION_ID = "search_engine";
export const FETCH_ENGINE_ITEM_OPERATION_ID = "fetch_engine_item";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const REQUIRES = { port: "engines", feature: "configured" } as const;

const engineOf = ({ services }: OperationContext) => {
  const engines = services.engines;
  if (!engines) throw new OperationRefusal("no context engine is configured", "unsupported");
  return engines;
};

const engineName = z.string().trim().min(1).max(200).describe("The engine's configured name.");

export const searchEngine = defineOperation({
  id: SEARCH_ENGINE_OPERATION_ID,
  description:
    "Runs one query against one context engine, as the engine's own search answers it: its hits " +
    "in its own order (rank, id, title, snippet), the time taken and the outcome (ok, failed or " +
    "timed-out). Searches that engine only; nothing is routed or fused and no answer is written.",
  input: z.object({
    engine: engineName,
    query: z.string().trim().min(1).max(ENGINE_QUERY_MAX).describe("The query text."),
  }),
  effect: "read",
  hints: READ_ONLY,
  requires: REQUIRES,
  evidence: { target: (a) => `engine ${a.engine} · search` },
  audit: { target: (a) => ({ entity: `engine:${a.engine}` }) },
  run: async (ctx, args) => {
    const result = await engineOf(ctx).trySearch(args.engine, args.query);
    if (!result)
      throw new OperationRefusal(`no context engine is named ${args.engine}`, "not-found");
    return {
      engine: args.engine,
      query: args.query,
      outcome: result.outcome,
      error: result.error,
      ms: result.ms,
      count: result.hits.length,
      hits: untrusted(args.engine, result.hits),
    };
  },
});

export const fetchEngineItem = defineOperation({
  id: FETCH_ENGINE_ITEM_OPERATION_ID,
  description:
    "Fetches one item from one context engine by the id a hit gave: title, version, update time " +
    "and its text cut to one answer chunk. `found` is false when the engine no longer has it.",
  input: z.object({
    engine: engineName,
    id: z.string().min(1).max(ENGINE_ITEM_ID_MAX).describe("The item id, as a hit gave it."),
  }),
  effect: "read",
  hints: READ_ONLY,
  requires: REQUIRES,
  evidence: { target: (a) => `engine ${a.engine} · item ${a.id}` },
  audit: { target: (a) => ({ entity: `engine:${a.engine}` }) },
  run: async (ctx, args) => {
    const result = await engineOf(ctx).tryFetch(args.engine, args.id);
    if (!result)
      throw new OperationRefusal(`no context engine is named ${args.engine}`, "not-found");
    const { item } = result;
    return {
      engine: args.engine,
      id: args.id,
      outcome: result.outcome,
      error: result.error,
      ms: result.ms,
      found: item !== null,
      item: item
        ? {
            title: item.title,
            version: item.version,
            updatedAt: item.updatedAt,
            url: item.url,
            truncated: item.truncated,
            content: untrusted(args.engine, item.content),
          }
        : null,
    };
  },
});
