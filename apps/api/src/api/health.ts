// Health reads (spec 045, contracts/surfaces.md). Operator session only; mounted under /api.
//
// GET /api/health/report?state&findingsOnly  → HealthReport   (health.report)
// GET /api/health/entities/:key              → EntityHealth   (health.entity)
//
// With no health source and no runtime the report is empty (`sources: []`) and the page says
// nothing is monitored; a well-formed entity key answers an empty view. A malformed key is 400
// `health.bad_entity`. Each call is audited once by `audited`.
import {
  checkStateSchema,
  type EntityHealthView,
  type HealthReportView,
} from "@infra-plane/contracts";
import { GateError, parseHealthEntityKey } from "@infra-plane/core";
import { Hono } from "hono";
import { z } from "zod";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

const EMPTY: HealthReportView = { checks: [], findings: [], metrics: [], sources: [] };

export const healthRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/report", (c) => {
    const q = c.req.query();
    return audited(c, "health.report", { args: q }, async () => {
      const query = parseInput(
        z.object({
          state: checkStateSchema.optional(),
          findingsOnly: z.enum(["true", "false"]).optional(),
        }),
        q,
      );
      const health = c.get("services").health;
      if (!health) return c.json(EMPTY);
      return c.json(
        health.report({
          ...(query.state !== undefined ? { state: query.state } : {}),
          ...(query.findingsOnly !== undefined
            ? { findingsOnly: query.findingsOnly === "true" }
            : {}),
        }),
      );
    });
  });

  r.get("/entities/:key", (c) => {
    const key = c.req.param("key");
    return audited(c, "health.entity", { target: { entity: key } }, async () => {
      const health = c.get("services").health;
      if (!health) {
        if (parseHealthEntityKey(key) === null) {
          throw new GateError("health.bad_entity", "That is not an entity key.");
        }
        const empty: EntityHealthView = { ...EMPTY, worst: null };
        return c.json(empty);
      }
      return c.json(health.entity(key));
    });
  });

  return r;
};
