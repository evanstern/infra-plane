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
//
// Draft eval cases made from conversations (spec 176 D3). A draft holds question text, so these
// calls never write it into an audit entry: they record the draft's id and version only.
// POST /api/evals/drafts {from, ...}   → 201 EvalDraftView             (eval.draft.create)
// GET  /api/evals/drafts               → { drafts }                    (eval.draft.list)
// GET  /api/evals/drafts/:id           → EvalDraftView                 (eval.draft.get)
// PUT  /api/evals/drafts/:id           → EvalDraftView                 (eval.draft.update)
// POST /api/evals/drafts/:id/add       → { draft, set }                (eval.draft.add)
//
// Model comparison (spec 176 D4): one set run once per chosen model for one role.
// POST /api/evals/matrices {set, role, models} → 202 EvalMatrixView      (eval.matrix.start)
// GET  /api/evals/matrices             → { matrices }                  (eval.matrix.list)
// GET  /api/evals/matrices/:id         → EvalMatrixView                (eval.matrix.get)
// POST /api/evals/matrices/:id/cancel  → EvalMatrixView                (eval.matrix.cancel)
import {
  addEvalDraftRequestSchema,
  createEvalDraftRequestSchema,
  EVAL_RUNS_LIMIT_DEFAULT,
  type EvalDraftAddResult,
  type EvalDraftList,
  type EvalDraftView,
  type EvalMatrixList,
  type EvalMatrixView,
  type EvalRunList,
  type EvalRunView,
  type EvalSetList,
  type EvalTranscriptView,
  evalDraftIdParamSchema,
  evalMatrixIdParamSchema,
  evalRunIdParamSchema,
  evalRunListQuerySchema,
  evalTranscriptIdParamSchema,
  startEvalMatrixRequestSchema,
  startEvalRunRequestSchema,
  updateEvalDraftRequestSchema,
} from "@infra-plane/contracts";
import { evalRunListView, evalRunView, evalTranscriptView, GateError } from "@infra-plane/core";
import type { Context } from "hono";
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

  r.post("/drafts", async (c) => {
    const raw = await readBody(c);
    // The source ids only; a draft's text is never an audit argument.
    return audited(c, "eval.draft.create", { args: asRecord(raw) }, async (actor, produced) => {
      const input = parseInput(createEvalDraftRequestSchema, raw);
      const { evalDrafts } = c.get("services");
      const draft = await evalDrafts.create(actor, input);
      produced.target = { evalDraftId: draft.id };
      return c.json(evalDrafts.view(draft) satisfies EvalDraftView, 201);
    });
  });

  r.get("/drafts", (c) =>
    audited(c, "eval.draft.list", {}, async (actor) => {
      const { evalDrafts } = c.get("services");
      const drafts = await evalDrafts.list(actor);
      return c.json({ drafts: drafts.map(evalDrafts.view) } satisfies EvalDraftList);
    }),
  );

  r.get("/drafts/:id", (c) => {
    const id = c.req.param("id");
    return audited(c, "eval.draft.get", { target: { evalDraftId: id } }, async (actor) => {
      parseInput(evalDraftIdParamSchema, c.req.param());
      const { evalDrafts } = c.get("services");
      return c.json(evalDrafts.view(await evalDrafts.get(actor, id)) satisfies EvalDraftView);
    });
  });

  r.put("/drafts/:id", async (c) => {
    const id = c.req.param("id");
    const raw = await readBody(c);
    return audited(
      c,
      "eval.draft.update",
      { target: { evalDraftId: id }, args: { expectedVersion: asRecord(raw).expectedVersion } },
      async (actor) => {
        parseInput(evalDraftIdParamSchema, c.req.param());
        const input = parseInput(updateEvalDraftRequestSchema, raw);
        const { evalDrafts } = c.get("services");
        const draft = await evalDrafts.update(actor, id, input.case, input.expectedVersion);
        return c.json(evalDrafts.view(draft) satisfies EvalDraftView);
      },
    );
  });

  r.post("/drafts/:id/add", async (c) => {
    const id = c.req.param("id");
    const raw = await readBody(c);
    return audited(
      c,
      "eval.draft.add",
      { target: { evalDraftId: id }, args: asRecord(raw) },
      async (actor) => {
        parseInput(evalDraftIdParamSchema, c.req.param());
        const input = parseInput(addEvalDraftRequestSchema, raw);
        const { evalDrafts } = c.get("services");
        const out = await evalDrafts.add(actor, id, input);
        return c.json({
          draft: evalDrafts.view(out.draft),
          set: out.set,
        } satisfies EvalDraftAddResult);
      },
    );
  });

  /** The comparison service, or the refusal a deployment without a model service gets. */
  const matrixOf = (c: Context<ApiEnv>) => {
    const m = c.get("services").evalMatrix;
    if (!m) throw new GateError("unsupported", "model comparison needs the model settings");
    return m;
  };

  r.post("/matrices", async (c) => {
    const raw = await readBody(c);
    return audited(c, "eval.matrix.start", { args: asRecord(raw) }, async (actor, produced) => {
      const input = parseInput(startEvalMatrixRequestSchema, raw);
      const matrix = matrixOf(c);
      const rec = await matrix.start(actor, input);
      produced.target = { evalMatrixId: rec.id, evalSet: rec.set };
      return c.json((await matrix.view(rec)) satisfies EvalMatrixView, 202);
    });
  });

  r.get("/matrices", (c) =>
    audited(c, "eval.matrix.list", {}, async () => {
      const matrix = matrixOf(c);
      const matrices = await Promise.all((await matrix.list()).map((m) => matrix.view(m)));
      return c.json({ matrices } satisfies EvalMatrixList);
    }),
  );

  r.get("/matrices/:id", (c) => {
    const id = c.req.param("id");
    return audited(c, "eval.matrix.get", { target: { evalMatrixId: id } }, async () => {
      parseInput(evalMatrixIdParamSchema, c.req.param());
      const matrix = matrixOf(c);
      return c.json((await matrix.view(await matrix.get(id))) satisfies EvalMatrixView);
    });
  });

  r.post("/matrices/:id/cancel", (c) => {
    const id = c.req.param("id");
    return audited(c, "eval.matrix.cancel", { target: { evalMatrixId: id } }, async (actor) => {
      parseInput(evalMatrixIdParamSchema, c.req.param());
      const matrix = matrixOf(c);
      return c.json((await matrix.view(await matrix.cancel(actor, id))) satisfies EvalMatrixView);
    });
  });

  return r;
};
