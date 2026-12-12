// Desired-vs-actual reads (spec 056, contracts/surfaces.md). Operator session only; mounted under
// /api. Each call is audited once by `audited`.
//
// GET /api/drift               → DriftReport   (drift.report)
// GET /api/drift/:host/:stack  → StackDrift    (drift.stack; 404 `drift.not_found`)
//
// With scheduled drift checks (spec 073) the report also carries `lastCheck` and `workspaces`.
// With no desired-state source configured the report is empty (`sources: []`) and a stack read is
// 404. A source that cannot be read is named in `sources` and the rest is still served.
import type { DriftReport } from "@infra-plane/contracts";
import { driftStackParamSchema } from "@infra-plane/contracts";
import { GateError, withDriftChecks } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

export const driftRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "drift.report", {}, async () => {
      const { drift, driftChecks, clock } = c.get("services");
      if (!drift) {
        const empty: DriftReport = { stacks: [], sources: [], readAt: clock().toISOString() };
        return c.json(await withDriftChecks(empty, driftChecks));
      }
      return c.json(await withDriftChecks(await drift.report(), driftChecks));
    }),
  );

  r.get("/:host/:stack", (c) => {
    const target = { host: c.req.param("host"), stack: c.req.param("stack") };
    return audited(c, "drift.stack", { target }, async () => {
      const { host, stack } = parseInput(driftStackParamSchema, target);
      const row = await c.get("services").drift?.stack(host, stack);
      if (!row) {
        throw new GateError(
          "drift.not_found",
          "No desired-state source or runtime knows that stack.",
        );
      }
      return c.json(row);
    });
  });

  return r;
};
