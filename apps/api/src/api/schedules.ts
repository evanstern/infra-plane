// Schedules (spec 047 D9, D10). Operator session only; mounted under /api, so every POST also
// passes the CSRF check. Every call writes one audit entry through `audited`, and the same
// scheduler service backs the `schedule_*` operations an agent reads through.
//
// GET    /api/schedules             → 200 scheduleListSchema      (schedule.list)
// GET    /api/schedules/:id         → 200 scheduleSchema          (schedule.get)
// GET    /api/schedules/:id/runs    ?limit&cursor → 200 scheduleRunsPageSchema (schedule.runs)
// POST   /api/schedules             → 201 scheduleSchema          (schedule.create)
// PATCH  /api/schedules/:id         → 200 scheduleSchema          (schedule.update)
// POST   /api/schedules/:id/pause   → 200 scheduleSchema          (schedule.pause)
// POST   /api/schedules/:id/resume  → 200 scheduleSchema          (schedule.resume)
// POST   /api/schedules/:id/run     → 200 scheduleRunSchema       (schedule.run_now; the started run)
// DELETE /api/schedules/:id         → 200 scheduleDeleteResponseSchema (schedule.delete)
//
// Bad input, an unknown job kind or a cadence under 5 minutes → 400 bad-input; unknown id → 404.
import {
  SCHEDULE_RUNS_LIMIT_DEFAULT,
  scheduleCreateRequestSchema,
  scheduleParamSchema,
  scheduleRunsQuerySchema,
  scheduleUpdateRequestSchema,
} from "@infra-plane/contracts";
import {
  scheduleJson,
  scheduleListJson,
  scheduleRunJson,
  scheduleRunsJson,
  scheduleWithLastRun,
} from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

const idOf = (c: { req: { param(name: string): string | undefined } }): string =>
  c.req.param("id") ?? "";

export const scheduleRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "schedule.list", {}, async () =>
      c.json(await scheduleListJson(c.get("services").scheduler)),
    ),
  );

  r.get("/:id", (c) => {
    const id = idOf(c);
    return audited(c, "schedule.get", { target: { scheduleId: id } }, async () => {
      parseInput(scheduleParamSchema, { id });
      const svc = c.get("services").scheduler;
      return c.json(await scheduleWithLastRun(svc, await svc.get(id)));
    });
  });

  r.get("/:id/runs", (c) => {
    const id = idOf(c);
    const query = c.req.query();
    return audited(
      c,
      "schedule.runs",
      { target: { scheduleId: id }, args: { scheduleId: id, ...query } },
      async () => {
        parseInput(scheduleParamSchema, { id });
        const q = parseInput(scheduleRunsQuerySchema, query);
        const svc = c.get("services").scheduler;
        await svc.get(id).catch(async (e: unknown) => {
          // A deleted schedule's runs stay readable; only an id that never existed is not found.
          const any = await svc.runs(id, { limit: 1 });
          if (any.items.length === 0) throw e;
        });
        return c.json(
          scheduleRunsJson(
            await svc.runs(id, {
              limit: q.limit ?? SCHEDULE_RUNS_LIMIT_DEFAULT,
              ...(q.cursor !== undefined ? { cursor: q.cursor } : {}),
            }),
          ),
        );
      },
    );
  });

  r.post("/", async (c) => {
    const body = await readBody(c);
    return audited(c, "schedule.create", { args: asRecord(body) }, async (actor, produced) => {
      const input = parseInput(scheduleCreateRequestSchema, body);
      const svc = c.get("services").scheduler;
      const s = await svc.create(actor, {
        title: input.title,
        jobKind: input.jobKind,
        ...(input.input !== undefined ? { input: input.input } : {}),
        cadence: input.cadence,
      });
      produced.target = { scheduleId: s.id };
      return c.json(scheduleJson(s, null), 201);
    });
  });

  r.patch("/:id", async (c) => {
    const id = idOf(c);
    const body = await readBody(c);
    return audited(
      c,
      "schedule.update",
      { target: { scheduleId: id }, args: { scheduleId: id, ...asRecord(body) } },
      async (actor) => {
        parseInput(scheduleParamSchema, { id });
        const input = parseInput(scheduleUpdateRequestSchema, body);
        const svc = c.get("services").scheduler;
        const s = await svc.update(actor, id, {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.jobKind !== undefined ? { jobKind: input.jobKind } : {}),
          ...(input.input !== undefined ? { input: input.input } : {}),
          ...(input.cadence !== undefined ? { cadence: input.cadence } : {}),
          ...(input.version !== undefined ? { version: input.version } : {}),
        });
        return c.json(await scheduleWithLastRun(svc, s));
      },
    );
  });

  for (const action of ["pause", "resume"] as const) {
    r.post(`/:id/${action}`, (c) => {
      const id = idOf(c);
      return audited(c, `schedule.${action}`, { target: { scheduleId: id } }, async (actor) => {
        parseInput(scheduleParamSchema, { id });
        const svc = c.get("services").scheduler;
        return c.json(await scheduleWithLastRun(svc, await svc[action](actor, id)));
      });
    });
  }

  r.post("/:id/run", (c) => {
    const id = idOf(c);
    return audited(c, "schedule.run_now", { target: { scheduleId: id } }, async (actor) => {
      parseInput(scheduleParamSchema, { id });
      return c.json(scheduleRunJson(await c.get("services").scheduler.runNow(actor, id)));
    });
  });

  r.delete("/:id", (c) => {
    const id = idOf(c);
    return audited(c, "schedule.delete", { target: { scheduleId: id } }, async (actor) => {
      parseInput(scheduleParamSchema, { id });
      await c.get("services").scheduler.delete(actor, id);
      return c.json({ deleted: true, id });
    });
  });

  return r;
};
