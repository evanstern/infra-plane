// Model providers and roles (spec 122, ADR-0110). Operator session only; mounted under /api, so
// every write also passes the CSRF check, and with IP_AUTHZ=cedar every method needs
// `settings.manage`. Every call writes one audit entry through `audited`; the audit arguments name
// the provider or role and the version, never fields, and no key value exists to log.
//
// GET    /api/models                       → ModelList            (models.list)
// PUT    /api/models/providers/:name       → ModelProviderView    (models.provider.set)
// DELETE /api/models/providers/:name       → { name, removed }    (models.provider.remove)
// POST   /api/models/providers/:name/test  → ModelTestResult      (models.provider.test), body: { model? }
// PUT    /api/models/roles/:role           → ModelRoleView        (models.role.set), body: { value }
// PUT    /api/models/local-only            → { localOnly }        (models.local_only.set)
// GET    /api/models/judge-check           → { check, minAgreement } (models.judge_check.get)
// POST   /api/models/judge-check           → ModelJudgeCheckView  (models.judge_check.run): runs the
//                                            judge role over the calibration cases
//
// A stale version is 409 `models.conflict` with the stored list in `details.current`. Local-only
// mode refuses a provider that is not on a private address as 409 `models.not_local`.
import {
  modelLocalOnlyRequestSchema,
  modelProviderNameSchema,
  modelProviderPutRequestSchema,
  modelRoleNameSchema,
  modelRolePutRequestSchema,
  modelVersionRequestSchema,
} from "@infra-plane/contracts";
import { GateError, isGateError } from "@infra-plane/core";
import { Hono } from "hono";
import { z } from "zod";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

const testBodySchema = z.object({ model: z.string().min(1).max(200).optional() }).strict();

export const modelRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  const serviceOf = (c: { get(k: "services"): ApiEnv["Variables"]["services"] }) => {
    const s = c.get("services").models;
    if (!s) throw new GateError("models.unavailable", "No model is configured.");
    return s;
  };

  const withCurrent = async <T>(
    c: { get(k: "services"): ApiEnv["Variables"]["services"] },
    run: () => Promise<T>,
  ): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      if (!isGateError(err) || err.code !== "models.conflict") throw err;
      const current = await serviceOf(c)
        .list()
        .catch(() => null);
      throw new GateError(err.code, err.message, { current });
    }
  };

  r.get("/", (c) => audited(c, "models.list", {}, async () => c.json(await serviceOf(c).list())));

  r.put("/providers/:name", async (c) => {
    const raw = c.req.param("name");
    const body = await readBody(c);
    const args = { provider: raw, expectedVersion: asRecord(body).expectedVersion };
    return audited(c, "models.provider.set", { target: { provider: raw }, args }, async (actor) => {
      const name = parseInput(modelProviderNameSchema, raw);
      const { expectedVersion, ...fields } = parseInput(modelProviderPutRequestSchema, body);
      const out = await withCurrent(c, () =>
        serviceOf(c).setProvider(actor, name, fields, expectedVersion),
      );
      return c.json(out.provider);
    });
  });

  r.delete("/providers/:name", async (c) => {
    const raw = c.req.param("name");
    const body = await readBody(c);
    const args = { provider: raw, expectedVersion: asRecord(body).expectedVersion };
    return audited(
      c,
      "models.provider.remove",
      { target: { provider: raw }, args },
      async (actor) => {
        const name = parseInput(modelProviderNameSchema, raw);
        const { expectedVersion } = parseInput(modelVersionRequestSchema, body);
        const out = await withCurrent(c, () =>
          serviceOf(c).removeProvider(actor, name, expectedVersion),
        );
        return c.json(out);
      },
    );
  });

  r.post("/providers/:name/test", async (c) => {
    const raw = c.req.param("name");
    const body = await readBody(c);
    return audited(c, "models.provider.test", { target: { provider: raw } }, async (actor) => {
      const name = parseInput(modelProviderNameSchema, raw);
      const { model } = parseInput(testBodySchema, body ?? {});
      return c.json(await serviceOf(c).test(actor, name, model));
    });
  });

  r.put("/roles/:role", async (c) => {
    const raw = c.req.param("role");
    const body = await readBody(c);
    const args = { role: raw, expectedVersion: asRecord(body).expectedVersion };
    return audited(c, "models.role.set", { target: { role: raw }, args }, async (actor) => {
      const role = parseInput(modelRoleNameSchema, raw);
      const { value, expectedVersion } = parseInput(modelRolePutRequestSchema, body);
      const out = await withCurrent(c, () =>
        serviceOf(c).setRole(actor, role, value, expectedVersion),
      );
      return c.json(out.role);
    });
  });

  r.put("/local-only", async (c) => {
    const body = await readBody(c);
    const args = { expectedVersion: asRecord(body).expectedVersion };
    return audited(c, "models.local_only.set", { args }, async (actor) => {
      const { localOnly, expectedVersion } = parseInput(modelLocalOnlyRequestSchema, body);
      const out = await withCurrent(c, () =>
        serviceOf(c).setLocalOnly(actor, localOnly, expectedVersion),
      );
      return c.json({ localOnly: out.localOnly });
    });
  });

  r.get("/judge-check", (c) =>
    audited(c, "models.judge_check.get", {}, async () =>
      c.json({
        check: await serviceOf(c).judgeCheck(),
        minAgreement: serviceOf(c).judgeMinAgreement,
        minTpr: serviceOf(c).judgeMinTpr,
        minTnr: serviceOf(c).judgeMinTnr,
      }),
    ),
  );

  r.post("/judge-check", (c) =>
    audited(c, "models.judge_check.run", {}, async (actor) =>
      c.json(await serviceOf(c).runJudgeCheck(actor)),
    ),
  );

  return r;
};
