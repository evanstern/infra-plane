// Host hygiene reads (spec 048). Operator session only; mounted under /api.
//
// GET /api/hygiene          → HygieneReport  (hygiene.report): a row per host and the key table
// GET /api/hygiene/:entity  → HygieneEntity  (hygiene.entity): one host, `vm:<vmid>` or `node:<name>`
//
// With no hygiene source the report is empty (`configured: false`) and the page says it is not
// configured; a well-formed entity answers an empty view. A malformed entity is 400
// `hygiene.bad_entity`. Each call is audited once by `audited`. Nothing here writes to a host.
import {
  HOST_ENTITY_PATTERN,
  type HygieneEntityView,
  type HygieneReportView,
} from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

const EMPTY: HygieneReportView = { configured: false, rows: [], keys: [] };

export const hygieneRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "hygiene.report", {}, async () => {
      const hygiene = c.get("services").hygiene;
      return c.json(hygiene ? await hygiene.report() : EMPTY);
    }),
  );

  r.get("/:entity", (c) => {
    const entity = c.req.param("entity");
    return audited(c, "hygiene.entity", { target: { entity } }, async () => {
      const hygiene = c.get("services").hygiene;
      if (!hygiene) {
        if (!HOST_ENTITY_PATTERN.test(entity)) {
          throw new GateError("hygiene.bad_entity", "That is not a host entity.");
        }
        const empty: HygieneEntityView = {
          configured: false,
          entity,
          name: null,
          state: "unknown",
          facts: null,
          lastAttempt: null,
        };
        return c.json(empty);
      }
      return c.json(await hygiene.entity(entity));
    });
  });

  return r;
};
