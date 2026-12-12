// Storage reads (spec 060, contracts/surfaces.md). Operator session only; mounted under /api.
//
// GET /api/storage/instances                 → StorageInstanceView[]  (storage.instances)
// GET /api/storage/probes                    → MountProbeStatusView[] (storage.probes)
// GET /api/storage/shares                    → ShareView[]            (storage.shares)
// GET /api/storage/shares/:instance/:share   → ShareDetail           (storage.share)
// GET /api/storage/instances/:instance/shares → InstanceShares      (storage.instance_shares): the
//                                               discovered and declared shares with visibility
// POST /api/storage/rescan                    → RescanResult         (storage.rescan), body: optional
//                                               `instance`; a scan already running is joined
// POST   /api/storage/instances/:instance/declared-shares        → ShareEntry (storage.declare_share)
// DELETE /api/storage/instances/:instance/declared-shares/:name  → {instance, name, removed: true} (storage.undeclare_share)
// GET /api/storage/report                    → StorageReport          (storage.report)
// GET /api/storage/forecast/:subject         → ForecastDetail         (storage.forecast)
//
// With no storage configured every route answers 404 and the feature is absent from the pages.
// A remount is not here: it is a plan of the action family `storage.remount` (plans API).
// Each call is audited once by `audited`.
import { declaredSharePutRequestSchema, rescanRequestSchema } from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

export const storageRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  const absent = (): GateError => new GateError("not-found", "No storage is configured.");

  r.get("/instances", (c) =>
    audited(c, "storage.instances", {}, async () => {
      const storage = c.get("services").storage;
      if (!storage) throw absent();
      return c.json(storage.instances());
    }),
  );

  r.get("/probes", (c) =>
    audited(c, "storage.probes", {}, async () => {
      const storage = c.get("services").storage;
      if (!storage) throw absent();
      return c.json(storage.probes());
    }),
  );

  r.get("/instances/:instance/shares", (c) => {
    const instance = c.req.param("instance");
    return audited(c, "storage.instance_shares", { target: { instance } }, async () => {
      const storage = c.get("services").storage;
      if (!storage) throw absent();
      return c.json(await storage.instanceShares(instance));
    });
  });

  r.post("/rescan", async (c) => {
    const body = await readBody(c);
    const instance = asRecord(body).instance;
    return audited(
      c,
      "storage.rescan",
      { target: { instance: typeof instance === "string" ? instance : null } },
      async () => {
        const storage = c.get("services").storage;
        if (!storage) throw absent();
        const req = parseInput(rescanRequestSchema, body);
        return c.json(await storage.rescan(req.instance));
      },
    );
  });

  r.post("/instances/:instance/declared-shares", async (c) => {
    const instance = c.req.param("instance");
    const body = await readBody(c);
    const name = asRecord(body).name;
    return audited(
      c,
      "storage.declare_share",
      { target: { instance, share: typeof name === "string" ? name : null } },
      async (actor) => {
        const storage = c.get("services").storage;
        if (!storage) throw absent();
        const req = parseInput(declaredSharePutRequestSchema, body);
        return c.json(await storage.declareShare(actor, instance, req));
      },
    );
  });

  r.delete("/instances/:instance/declared-shares/:name", (c) => {
    const instance = c.req.param("instance");
    const name = c.req.param("name");
    return audited(
      c,
      "storage.undeclare_share",
      { target: { instance, share: name } },
      async (actor) => {
        const storage = c.get("services").storage;
        if (!storage) throw absent();
        await storage.removeDeclaredShare(actor, instance, name);
        return c.json({ instance, name, removed: true as const });
      },
    );
  });

  r.get("/shares", (c) =>
    audited(c, "storage.shares", {}, async () => {
      const storage = c.get("services").storage;
      if (!storage) throw absent();
      return c.json(await storage.shares());
    }),
  );

  r.get("/shares/:instance/:share", (c) => {
    const instance = c.req.param("instance");
    const share = c.req.param("share");
    return audited(
      c,
      "storage.share",
      { target: { entity: `share:${instance}/${share}` } },
      async () => {
        const storage = c.get("services").storage;
        if (!storage) throw absent();
        return c.json(await storage.share(instance, share));
      },
    );
  });

  r.get("/report", (c) =>
    audited(c, "storage.report", {}, async () => {
      const storage = c.get("services").storage;
      if (!storage) throw absent();
      return c.json(await storage.report());
    }),
  );

  r.get("/forecast/:subject", (c) => {
    const subject = c.req.param("subject");
    return audited(c, "storage.forecast", { target: { subject } }, async () => {
      const storage = c.get("services").storage;
      if (!storage) throw absent();
      return c.json(await storage.forecast(subject));
    });
  });

  return r;
};
