// Scheduled drift checks and the per-stack reconcile switch (spec 073, contracts/surfaces.md).
// Operator session only; mounted under /api, so a PUT also passes the CSRF check. Each call is
// audited once by `audited`. No body here holds a secret or an attribute value: findings are
// resource addresses, actions and attribute names, and a config diff was redacted and capped when
// the check stored it.
//
// GET /api/drift-checks?limit=                    → DriftChecksResponse (drift_checks.list), newest first
// GET /api/drift-checks/:id                       → DriftCheckView      (drift_checks.get; 404 not-found)
// GET /api/stacks/:host/:stack/reconcile          → ReconcileView       (reconcile.get)
// PUT /api/stacks/:host/:stack/reconcile {enabled} → ReconcileView      (reconcile.set; operator only)
//
// With no desired-state source and no IaC workspace the list is empty and the rest are 404. The
// switch only records a setting; whether a check proposes a plan is decided when it runs.
import {
  DRIFT_CHECKS_LIMIT_DEFAULT,
  type DriftChecksResponse,
  driftChecksQuerySchema,
  driftStackParamSchema,
  reconcileSwitchBodySchema,
} from "@infra-plane/contracts";
import { GateError, summaryOf } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

export const driftCheckRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) => {
    const query = c.req.query();
    return audited(c, "drift_checks.list", { args: query }, async () => {
      const q = parseInput(driftChecksQuerySchema, query);
      const { driftChecks } = c.get("services");
      const checks = driftChecks
        ? await driftChecks.list(q.limit ?? DRIFT_CHECKS_LIMIT_DEFAULT)
        : [];
      const body: DriftChecksResponse = { checks: checks.map(summaryOf) };
      return c.json(body);
    });
  });

  r.get("/:id", (c) => {
    const id = c.req.param("id");
    return audited(c, "drift_checks.get", { target: { driftCheck: id } }, async () => {
      const check = await c.get("services").driftChecks?.get(id);
      if (!check) throw new GateError("not-found", "No drift check has that id.");
      return c.json(check);
    });
  });

  return r;
};

export const reconcileRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  const stackOf = (c: { req: { param(name: string): string | undefined } }) => {
    const { host, stack } = parseInput(driftStackParamSchema, {
      host: c.req.param("host"),
      stack: c.req.param("stack"),
    });
    return { host, stack, key: `${host}/${stack}` };
  };
  const reconcilerOf = (c: { get(k: "services"): ApiEnv["Variables"]["services"] }) => {
    const reconciler = c.get("services").reconciler;
    if (!reconciler) {
      throw new GateError("unsupported", "Scheduled drift checks are not configured.");
    }
    return reconciler;
  };

  r.get("/:host/:stack/reconcile", (c) => {
    const target = { host: c.req.param("host"), stack: c.req.param("stack") };
    return audited(c, "reconcile.get", { target }, async () => {
      const { key } = stackOf(c);
      return c.json(await reconcilerOf(c).view(key));
    });
  });

  r.put("/:host/:stack/reconcile", async (c) => {
    const target = { host: c.req.param("host"), stack: c.req.param("stack") };
    const body = await readBody(c);
    return audited(c, "reconcile.set", { target, args: asRecord(body) }, async (actor) => {
      const { key } = stackOf(c);
      const { enabled } = parseInput(reconcileSwitchBodySchema, body);
      return c.json(await reconcilerOf(c).set(actor, key, enabled));
    });
  });

  return r;
};
