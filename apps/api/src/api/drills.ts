// Restore drills (spec 049). Operator session only; mounted under /api.
//
// GET /api/drills             → DrillsResponse: every drill plan with its proof, the declared
//                                checks and the targets left behind
// GET /api/drills?subject=vm:N → the same for one subject
//
// With no drill adapter the body is `configured: false` and empty, and the Backups tab says drills
// are not configured. Drills are proposed and run as plans (POST /api/plans, drill.run and
// drill.cleanup); nothing here writes. Each call is audited once by `audited`.
import { drillsQuerySchema, subjectKeySchema } from "@infra-plane/contracts";
import { drillsResponseOf, GateError, NO_DRILLS } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

export const drillRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) => {
    const query = drillsQuerySchema.parse(c.req.query());
    return audited(
      c,
      "list_drills",
      query.subject === undefined ? {} : { target: { subject: query.subject } },
      async () => {
        if (query.subject !== undefined && !subjectKeySchema.safeParse(query.subject).success) {
          throw new GateError("bad-input", "subject must be vm:<vmid> or service:<name>");
        }
        const drills = c.get("services").drills;
        return c.json(drills ? await drillsResponseOf(drills, query.subject) : NO_DRILLS);
      },
    );
  });

  return r;
};
