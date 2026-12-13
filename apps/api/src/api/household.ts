// The household status page (spec 133, ADR-0126). Mounted under /api.
//
// GET /api/household/status → HouseholdStatusView   (household.status)
//
// The household role or any operator may read it (the authorization middleware decides). The view
// holds each marked service's plain state and the operator's reason; nothing internal. With no
// catalog configured the list is empty. A read is audited once, as a read.
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

export const householdRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/status", (c) =>
    audited(c, "household.status", {}, async () => {
      const { household, clock } = c.get("services");
      if (!household) return c.json({ services: [], readAt: clock().toISOString() });
      return c.json(await household.view());
    }),
  );

  return r;
};
