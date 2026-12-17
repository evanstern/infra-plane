// Answer-quality evals (spec 068, D5). Operator session only; mounted under /api, so requireSession
// and requireCsrf already ran, and an agent key is refused before it gets here. Starting and
// cancelling a run are record writes, so the service checks the actor is an operator again. Every
// call is audited once by `audited`. No MCP tool exposes these.
//
// GET  /api/evals/sets                 → { sets }                      (eval.set.list)
// POST /api/evals/runs { set }         → 202 EvalRunView (running)     (eval.run.start)
// GET  /api/evals/runs ?set&limit&cursor → { runs, nextCursor }        (eval.run.list)
// GET  /api/evals/runs/:id             → EvalRunView                   (eval.run.get)
// POST /api/evals/runs/:id/cancel      → EvalRunView                   (eval.run.cancel)
// GET  /api/evals/transcripts/:id      → EvalTranscriptView, indented  (eval.transcript.get)
import {
  EVAL_RUNS_LIMIT_DEFAULT,
  type EvalRunList,
  type EvalRunView,
  type EvalSetList,
  type EvalTranscriptView,
  evalRunIdParamSchema,
  evalRunListQuerySchema,
  evalTranscriptIdParamSchema,
  startEvalRunRequestSchema,
} from "@infra-plane/contracts";
import { evalRunListView, evalRunView, evalTranscriptView } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

export const evalRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/sets", (c) =>
    audited(c, "eval.set.list", {}, async () =>
      c.json({ sets: c.get("services").evals.sets() } satisfies EvalSetList),
    ),
  );

  r.post("/runs", async (c) => {
    const raw = await readBody(c);
    return audited(c, "eval.run.start", { args: asRecord(raw) }, async (actor, produced) => {
      const input = parseInput(startEvalRunRequestSchema, raw);
      const run = await c.get("services").evals.start(actor, input.set);
      produced.target = { evalRunId: run.id, evalSet: run.set };
      return c.json(evalRunView(run) satisfies EvalRunView, 202);
    });
  });

  r.get("/runs", (c) => {
    const q = c.req.query();
    return audited(c, "eval.run.list", { args: q }, async () => {
      const query = parseInput(evalRunListQuerySchema, q);
      const page = await c.get("services").evals.list(
        {
          limit: query.limit ?? EVAL_RUNS_LIMIT_DEFAULT,
          ...(query.cursor ? { cursor: query.cursor } : {}),
        },
        query.set ? { set: query.set } : {},
      );
      return c.json(evalRunListView(page) satisfies EvalRunList);
    });
  });

  r.get("/runs/:id", (c) => {
    const id = c.req.param("id");
    return audited(c, "eval.run.get", { target: { evalRunId: id } }, async () => {
      parseInput(evalRunIdParamSchema, c.req.param());
      return c.json(evalRunView(await c.get("services").evals.get(id)) satisfies EvalRunView);
    });
  });

  r.post("/runs/:id/cancel", (c) => {
    const id = c.req.param("id");
    return audited(c, "eval.run.cancel", { target: { evalRunId: id } }, async (actor) => {
      parseInput(evalRunIdParamSchema, c.req.param());
      const run = await c.get("services").evals.cancel(actor, id);
      return c.json(evalRunView(run) satisfies EvalRunView);
    });
  });

  // The transcript of a failed task trial (spec 170 D8, D9): the audit rows of the trial, the
  // assertions with the value found at each pointer, and the minefield hits. It is read in a
  // browser tab from a link, so it is served as JSON with two-space indents.
  r.get("/transcripts/:id", (c) => {
    const id = c.req.param("id");
    return audited(c, "eval.transcript.get", { target: { evalTranscriptId: id } }, async () => {
      parseInput(evalTranscriptIdParamSchema, c.req.param());
      const view: EvalTranscriptView = evalTranscriptView(
        await c.get("services").evals.transcript(id),
      );
      return new Response(`${JSON.stringify(view, null, 2)}\n`, {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    });
  });

  return r;
};
