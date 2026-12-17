// The guard's status and eval (spec 173 D9, SC5). Operator session only; mounted under /api, so an
// agent key is refused before it gets here. The eval run is a record write the service checks the
// actor for again. No MCP tool exposes these.
//
// GET  /api/guard       → GuardStatus     (guard.status)
// POST /api/guard/eval  → GuardEvalReport (guard.eval.run)
import type { GuardEvalReport, GuardStatus } from "@infra-plane/contracts";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

export const guardRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "guard.status", {}, async () =>
      c.json((await c.get("services").guardService.status()) satisfies GuardStatus),
    ),
  );

  r.post("/eval", (c) =>
    audited(c, "guard.eval.run", {}, async (actor) =>
      c.json((await c.get("services").guardService.run(actor)) satisfies GuardEvalReport),
    ),
  );

  return r;
};
