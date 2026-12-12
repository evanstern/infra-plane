// Storage reads (spec 060, contracts/surfaces.md). Operator session only; mounted under /api.
//
// GET /api/storage/instances                 → StorageInstanceView[]  (storage.instances)
// GET /api/storage/probes                    → MountProbeStatusView[] (storage.probes)
// GET /api/storage/shares                    → ShareView[]            (storage.shares)
// GET /api/storage/shares/:instance/:share   → ShareDetail           (storage.share)
// GET /api/storage/report                    → StorageReport          (storage.report)
// GET /api/storage/forecast/:subject         → ForecastDetail         (storage.forecast)
//
// With no storage configured every route answers 404 and the feature is absent from the pages.
// A remount is not here: it is a plan of the action family `storage.remount` (plans API).
// Each call is audited once by `audited`.
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";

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
