// The sandbox list and Close (spec 181 D9, ADR-0136). Operator session only; mounted under /api, so
// the write also passes the CSRF check. Opening a sandbox has no route: only the app's own check
// job (and, later, a policy-allowed caller of the service) opens one.
//
// GET  /api/sandboxes            → SandboxesResponse  (sandbox.list); `configured: false` when
//                                  IP_SANDBOX is unset, with nothing else to show
// POST /api/sandboxes/:id/close  → SandboxView        (sandbox.close_request)
//
// The service audits the close itself (`sandbox.close`); the route's entry records the request.
import type { SandboxesResponse } from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

const NOT_CONFIGURED: SandboxesResponse = {
  configured: false,
  adapter: null,
  defaults: null,
  maxOpen: null,
  execTimeoutSec: null,
  openCount: 0,
  lastReapAt: null,
  recipes: 0,
  sandboxes: [],
};

export const sandboxRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "sandbox.list", {}, async () => {
      const s = c.get("services").sandbox;
      return c.json(s ? await s.status() : NOT_CONFIGURED);
    }),
  );

  r.post("/:id/close", (c) => {
    const id = c.req.param("id");
    return audited(c, "sandbox.close_request", { target: { sandbox: id } }, async (actor) => {
      const s = c.get("services").sandbox;
      if (!s) throw new GateError("sandbox.not_configured", "Sandboxes are not set up.");
      return c.json(await s.close(actor, id));
    });
  });

  return r;
};
