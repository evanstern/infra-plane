// Host access settings (spec 064, ADR-0043). Operator session only; mounted under /api, so every
// write also passes the CSRF check. Every call writes one audit entry through `audited`; the audit
// arguments name the host and the version, never fields, and no key value exists to log.
//
// GET    /api/host-access                  → HostAccessList     (host_access.list)
// PUT    /api/host-access/:entity          → HostAccessView     (host_access.set), body: the fields
//                                            and `expectedVersion` (null creates)
// POST   /api/host-access/:entity/disable  → HostAccessView     (host_access.disable)
// POST   /api/host-access/:entity/enable   → HostAccessView     (host_access.enable)
// DELETE /api/host-access/:entity          → { entity, removed, host }  (host_access.reset)
// POST   /api/host-access/:entity/test     → HostAccessTestResult (host_access.test): one read-only
//                                            collection for that host; nothing is stored
//
// A stale version is 409 `host_access.conflict` with the stored host in `details.current`. Under
// IP_HYGIENE=fake the list says `readOnly` and every write is 409 `host_access.read_only`. Without
// hygiene the list is empty and writes are 409 `host_access.read_only`.
import {
  hostAccessPutRequestSchema,
  hostAccessVersionRequestSchema,
  hostEntitySchema,
} from "@infra-plane/contracts";
import { GateError, isGateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

const entityOf = (raw: string): string => parseInput(hostEntitySchema, raw);

export const hostAccessRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  const serviceOf = (c: { get(k: "services"): ApiEnv["Variables"]["services"] }) => {
    const s = c.get("services").hostAccess;
    if (!s) throw new GateError("host_access.read_only", "Host access is not configured.");
    return s;
  };

  r.get("/", (c) =>
    audited(c, "host_access.list", {}, async () => {
      const s = c.get("services").hostAccess;
      if (!s) {
        return c.json({
          mode: "none",
          readOnly: true,
          note: "Host access is not configured: set IP_HYGIENE=ssh.",
          hosts: [],
        });
      }
      return c.json(await s.list());
    }),
  );

  r.put("/:entity", async (c) => {
    const raw = c.req.param("entity");
    const body = await readBody(c);
    const args = { entity: raw, expectedVersion: asRecord(body).expectedVersion };
    return audited(c, "host_access.set", { target: { entity: raw }, args }, async (actor) => {
      const entity = entityOf(raw);
      const { expectedVersion, ...fields } = parseInput(hostAccessPutRequestSchema, body);
      const service = serviceOf(c);
      try {
        return c.json(await service.set(actor, entity, fields, expectedVersion));
      } catch (err) {
        if (!isGateError(err) || err.code !== "host_access.conflict") throw err;
        const current = await service.get(entity).catch(() => null);
        throw new GateError(err.code, err.message, { current });
      }
    });
  });

  const toggle = (path: "disable" | "enable") =>
    r.post(`/:entity/${path}`, async (c) => {
      const raw = c.req.param("entity");
      const body = await readBody(c);
      const args = { entity: raw, expectedVersion: asRecord(body).expectedVersion };
      return audited(c, `host_access.${path}`, { target: { entity: raw }, args }, async (actor) => {
        const entity = entityOf(raw);
        const { expectedVersion } = parseInput(hostAccessVersionRequestSchema, body);
        const service = serviceOf(c);
        return c.json(await service[path](actor, entity, expectedVersion));
      });
    });
  toggle("disable");
  toggle("enable");

  r.delete("/:entity", async (c) => {
    const raw = c.req.param("entity");
    const body = await readBody(c);
    const args = { entity: raw, expectedVersion: asRecord(body).expectedVersion };
    return audited(c, "host_access.reset", { target: { entity: raw }, args }, async (actor) => {
      const entity = entityOf(raw);
      const { expectedVersion } = parseInput(hostAccessVersionRequestSchema, body);
      const res = await serviceOf(c).reset(actor, entity, expectedVersion);
      return c.json({ entity, removed: res.removed, host: res.host });
    });
  });

  r.post("/:entity/test", (c) => {
    const raw = c.req.param("entity");
    return audited(c, "host_access.test", { target: { entity: raw } }, async () => {
      const entity = entityOf(raw);
      return c.json(await serviceOf(c).test(entity));
    });
  });

  return r;
};
