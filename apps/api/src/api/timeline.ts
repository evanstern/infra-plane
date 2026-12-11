// The unified change timeline (spec 043). Operator session only; mounted under /api.
//
// GET /api/timeline   ?from&to&entity&kind&actor&limit&cursor → TimelinePage, newest first
//
// `kind` repeats or is comma-separated. The core timeline service validates every value; a bad one
// is a TimelineError that `audited` answers as 400 with its registry code. A read, so audited as
// `timeline.list`; one unreachable source is a 200 with its name in `unreachable`.
import { timelineQuerySchema } from "@infra-plane/contracts";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

export const timelineRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", async (c) => {
    const kinds = c.req.queries("kind");
    const raw = { ...c.req.query(), ...(kinds ? { kind: kinds } : {}) };
    return audited(c, "timeline.list", { args: raw }, async () =>
      c.json(await c.get("services").timeline.list(parseInput(timelineQuerySchema, raw))),
    );
  });

  return r;
};
