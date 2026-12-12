// The unified change timeline (spec 043). Operator session only; mounted under /api.
//
// GET /api/timeline   ?from&to&entity&kind&actor&limit&cursor → TimelinePage, newest first
//
// `kind` repeats or is comma-separated. The core timeline service validates every value; a bad one
// is a TimelineError that `audited` answers as 400 with its registry code. A read, so audited as
// `timeline.list`; one unreachable source is a 200 with its name in `unreachable`.

import { timelineQuerySchema } from "@infra-plane/contracts";
import { filterTimelineEvents } from "@infra-plane/core";
import { Hono } from "hono";
import { allowOf } from "../auth/authorize.js";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

export const timelineRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", async (c) => {
    const kinds = c.req.queries("kind");
    const raw = { ...c.req.query(), ...(kinds ? { kind: kinds } : {}) };
    return audited(c, "timeline.list", { args: raw }, async () => {
      const page = await c.get("services").timeline.list(parseInput(timelineQuerySchema, raw));
      return c.json({ ...page, events: await filterTimelineEvents(page.events, allowOf(c)) });
    });
  });

  return r;
};
