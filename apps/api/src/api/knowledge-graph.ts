// The knowledge graph view (spec 132, ADR-0125). Operator session only; mounted at `/api`.
//
// GET /api/knowledge-graph?focus=<key>&depth=1|2&hints=true|false → KnowledgeGraphView
//
// Without `focus` the whole estate is returned with catalog links only. A malformed focus is 400
// `dependencies.bad_entity` (or `bad-input` when it does not match the key pattern), an unknown one
// 404 `dependencies.not_found`. The result is cut to what the caller may read (spec 113 D9c), so a
// document linked only to out-of-scope entities is dropped. Each call is audited once.
import { knowledgeGraphRequestSchema } from "@infra-plane/contracts";
import { filterKnowledgeGraph, GateError } from "@infra-plane/core";
import { Hono } from "hono";
import { allowOf } from "../auth/authorize.js";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

/** The query string as the request schema expects it; a value that is not a number or a boolean is left for the schema to refuse. */
const requestOf = (q: Record<string, string | undefined>): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  if (q.focus !== undefined && q.focus !== "") out.focus = q.focus;
  if (q.depth !== undefined) out.depth = /^\d+$/.test(q.depth) ? Number(q.depth) : q.depth;
  if (q.hints !== undefined) {
    out.hints = q.hints === "true" ? true : q.hints === "false" ? false : q.hints;
  }
  return out;
};

export const knowledgeGraphRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/knowledge-graph", (c) => {
    const q = c.req.query();
    return audited(
      c,
      "knowledge_graph.get",
      { target: { entity: q.focus ?? null }, args: q },
      async () => {
        const request = parseInput(knowledgeGraphRequestSchema, requestOf(q));
        const kg = c.get("services").knowledgeGraph;
        if (!kg) {
          throw new GateError("dependencies.not_found", "The knowledge graph is not available.");
        }
        return c.json(await filterKnowledgeGraph(await kg.view(request), allowOf(c)));
      },
    );
  });

  return r;
};
