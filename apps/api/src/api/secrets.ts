// Secret inventory reads (spec 057, contracts/surfaces.md). Operator session only; mounted under
// /api. Each call is audited once by `audited`. Names, folders, ages and states only: no schema or
// code path here can carry a secret's value.
//
// GET /api/secrets                  → SecretInventory  (secrets.list)
// GET /api/secrets?entity=<key>     → SecretInventory  (secrets.entity): the rows of one stack
//                                     (host/stack) or catalog service; 400 `secrets.bad_entity`
//
// With no secret source configured the inventory is empty (`sources: []`).
import type { SecretInventory } from "@infra-plane/contracts";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

export const secretsRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) => {
    const entity = c.req.query("entity");
    const target = entity !== undefined ? { entity } : undefined;
    return audited(
      c,
      entity !== undefined ? "secrets.entity" : "secrets.list",
      target ? { target } : {},
      async () => {
        const { secrets, clock } = c.get("services");
        if (!secrets) {
          const empty: SecretInventory = { rows: [], sources: [], readAt: clock().toISOString() };
          return c.json(empty);
        }
        return c.json(
          entity !== undefined ? await secrets.forEntity(entity) : await secrets.inventory(),
        );
      },
    );
  });

  return r;
};
