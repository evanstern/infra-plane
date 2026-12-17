// Executable runbooks (spec 118, ADR-0074). Operator session only; mounted under /api, so every
// POST also passes the CSRF check. Every call writes one audit entry through `audited`; a step's
// own operation and the run's start and finish are audited by the run service.
//
// GET  /api/runbooks                         → runbookListSchema
// GET  /api/runbooks/get?id=<runbook id>     → runbookViewSchema (404 not-found)
// GET  /api/runbooks/runs?runbookId&limit    → runbookRunsSchema, newest first
// POST /api/runbooks/runs                    body { runbookId, params? } → 201 runbookRunSchema
// GET  /api/runbooks/runs/:runId             → runbookRunSchema (settles steps whose plan was decided)
// POST /api/runbooks/runs/:runId/step        body { step?, toNextWrite?, confirm?, reason? }
//                                            → runbookStepResultSchema; a write previews until confirm
// POST /api/runbooks/runs/:runId/approval   body { fingerprints: [{ step, commandSha256, host, account }] }
//                                            → runbookRunSchema (ADR-0131: one approval of the commands)
// POST /api/runbooks/runs/:runId/skip        body { step, reason } → runbookRunSchema
//
// A step out of order or a finished run is 422 precheck-failed; an agent session is 403.

import {
  runbookIdSchema,
  runbookRunApproveRequestSchema,
  runbookRunIdSchema,
  runbookRunsQuerySchema,
  runbookSkipRequestSchema,
  runbookStartRequestSchema,
  runbookStepRequestSchema,
} from "@infra-plane/contracts";
import { filterRunbookRuns, GateError } from "@infra-plane/core";
import { Hono } from "hono";
import { allowOf } from "../auth/authorize.js";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

export const runbookRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();
  const svc = (c: { get(k: "services"): ApiEnv["Variables"]["services"] }) =>
    c.get("services").runbooks;

  r.get("/", (c) => audited(c, "runbook.list", {}, async () => c.json(await svc(c).list())));

  r.get("/get", (c) => {
    const id = c.req.query("id") ?? "";
    return audited(c, "runbook.get", { target: { runbookId: id } }, async () => {
      const v = await svc(c).get(parseInput(runbookIdSchema, id));
      if (!v) throw new GateError("not-found", `no such runbook: ${id}`);
      return c.json(v);
    });
  });

  r.get("/runs", (c) =>
    audited(c, "runbook.runs", { args: c.req.query() }, async () => {
      const q = parseInput(runbookRunsQuerySchema, c.req.query());
      const runs = await svc(c).runs({
        ...(q.runbookId === undefined ? {} : { runbookId: q.runbookId }),
        ...(q.limit === undefined ? {} : { limit: q.limit }),
      });
      return c.json({ runs: await filterRunbookRuns(runs, allowOf(c)) });
    }),
  );

  r.post("/runs", async (c) => {
    const body = await readBody(c);
    return audited(c, "runbook.run.start", { args: asRecord(body) }, async (actor, produced) => {
      const input = parseInput(runbookStartRequestSchema, body);
      const run = await svc(c).start({ actor, surface: "ui" }, input);
      produced.target = { runId: run.id, runbookId: run.runbookId };
      return c.json(run, 201);
    });
  });

  r.get("/runs/:runId", (c) => {
    const id = c.req.param("runId");
    return audited(c, "runbook.run.get", { target: { runId: id } }, async () =>
      c.json(await svc(c).getRun(parseInput(runbookRunIdSchema, id))),
    );
  });

  r.post("/runs/:runId/step", async (c) => {
    const id = c.req.param("runId");
    const body = await readBody(c);
    return audited(
      c,
      "runbook.run.step",
      { target: { runId: id }, args: asRecord(body) },
      async (actor) => {
        const req = parseInput(runbookStepRequestSchema, body);
        return c.json(
          await svc(c).runStep({ actor, surface: "ui" }, parseInput(runbookRunIdSchema, id), req),
        );
      },
    );
  });

  r.post("/runs/:runId/approval", async (c) => {
    const id = c.req.param("runId");
    const body = await readBody(c);
    return audited(
      c,
      "runbook.run.approve",
      { target: { runId: id }, args: asRecord(body) },
      async (actor) => {
        const req = parseInput(runbookRunApproveRequestSchema, body);
        return c.json(
          await svc(c).approveRun(
            { actor, surface: "ui" },
            parseInput(runbookRunIdSchema, id),
            req.fingerprints,
          ),
        );
      },
    );
  });

  r.post("/runs/:runId/skip", async (c) => {
    const id = c.req.param("runId");
    const body = await readBody(c);
    return audited(
      c,
      "runbook.run.skip",
      { target: { runId: id }, args: asRecord(body) },
      async (actor) => {
        const req = parseInput(runbookSkipRequestSchema, body);
        return c.json(
          await svc(c).skipStep(
            { actor, surface: "ui" },
            parseInput(runbookRunIdSchema, id),
            req.step,
            req.reason,
          ),
        );
      },
    );
  });

  return r;
};
