// The effective configuration view (spec 125 D5, ADR-0115). Read-only and operator-only: where each
// variable and section came from (realm, env (deprecated), env, default), and secrets by name with set or missing.
// No value of a secret exists in the view, so none can reach the response or the audit entry.
//
// GET /api/realm → RealmView (realm.view)
import type { RealmView } from "@infra-plane/contracts";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

const EMPTY: RealmView = { manifest: null, warnings: [], variables: [], sections: [] };

export const realmRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();
  r.get("/", (c) =>
    audited(c, "realm.view", {}, async () => c.json(c.get("services").realm ?? EMPTY)),
  );
  return r;
};
