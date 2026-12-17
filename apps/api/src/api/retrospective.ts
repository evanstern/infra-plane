// The weekly retrospective (spec 177). Operator session only. A proposal holds what a model
// worded from code-built facts and the audit rows it rests on; nothing here accepts on its own.
//
// GET  /api/retrospective                              → { enabled, miners, runs }   (retrospective.list)
// GET  /api/retrospective/runs/:run                    → RetroRunRecord               (retrospective.get)
// POST /api/retrospective/run                          → { state, run? }              (retrospective.run)
// POST /api/retrospective/runs/:run/proposals/:id/accept  {opened}  → { run, proposal }  (retrospective.accept)
// POST /api/retrospective/runs/:run/proposals/:id/dismiss          → { run, proposal }  (retrospective.dismiss)
//
// Each call writes one audit entry. An accept or a dismiss records the finding key, the miner and
// the audit sequence numbers the proposal cites, never the question or the wording.
import { decisionAuditArgs, GateError, type RetroService } from "@infra-plane/core";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

const paramsSchema = z.object({
  run: z.string().min(1).max(200),
  id: z.string().min(1).max(40),
});
const runParamSchema = z.object({ run: z.string().min(1).max(200) });
const acceptBodySchema = z.object({ opened: z.boolean().optional() }).strict();

export const retrospectiveRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  const serviceOf = (c: Context<ApiEnv>): RetroService => {
    const s = c.get("services").retro;
    if (!s) {
      throw new GateError(
        "unsupported",
        "the weekly retrospective is off; enable a miner with IP_RETRO_MINERS",
      );
    }
    return s;
  };

  r.get("/", (c) =>
    audited(c, "retrospective.list", {}, async (actor) => {
      const retro = c.get("services").retro;
      if (!retro) return c.json({ enabled: false, runs: [] });
      return c.json({ enabled: true, runs: await retro.list(actor) });
    }),
  );

  r.get("/runs/:run", (c) =>
    audited(c, "retrospective.get", { target: { runId: c.req.param("run") } }, async (actor) => {
      const { run } = parseInput(runParamSchema, c.req.param());
      return c.json(await serviceOf(c).get(actor, run));
    }),
  );

  r.post("/run", (c) =>
    audited(c, "retrospective.run", {}, async (actor, produced) => {
      const out = await serviceOf(c).runNow(actor);
      if (out.state === "complete" || out.state === "stopped") {
        produced.target = { runId: out.run.id };
        produced.args = {
          trigger: "manual",
          state: out.run.state,
          rowsRead: out.run.rowsRead,
          found: out.run.found,
          deduped: out.run.deduped,
          capped: out.run.capped,
          proposed: out.run.proposals.length,
        };
        return c.json({ state: out.state, run: out.run }, 201);
      }
      return c.json({ state: out.state });
    }),
  );

  r.post("/runs/:run/proposals/:id/accept", async (c) => {
    const raw = await readBody(c);
    return audited(
      c,
      "retrospective.accept",
      { target: { runId: c.req.param("run"), proposalId: c.req.param("id") }, args: asRecord(raw) },
      async (actor, produced) => {
        const p = parseInput(paramsSchema, c.req.param());
        const body = parseInput(acceptBodySchema, raw ?? {});
        const out = await serviceOf(c).accept(actor, p.run, p.id, {
          ...(body.opened !== undefined ? { opened: body.opened } : {}),
        });
        produced.args = decisionAuditArgs(out.proposal);
        return c.json(out);
      },
    );
  });

  r.post("/runs/:run/proposals/:id/dismiss", (c) =>
    audited(
      c,
      "retrospective.dismiss",
      { target: { runId: c.req.param("run"), proposalId: c.req.param("id") } },
      async (actor, produced) => {
        const p = parseInput(paramsSchema, c.req.param());
        const out = await serviceOf(c).dismiss(actor, p.run, p.id);
        produced.args = decisionAuditArgs(out.proposal);
        return c.json(out);
      },
    ),
  );

  return r;
};
