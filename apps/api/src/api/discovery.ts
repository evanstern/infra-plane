// Network discovery and source-of-truth sync (spec 129, ADR-0120). Operator session only; mounted
// under /api, so every POST also passes the CSRF check. Every call writes one audit entry through
// `audited`. Nothing here sends a probe: a scan, an adoption and an ignore are plans (`plan_change`).
//
// GET  /api/discovery/status       → DiscoveryStatusView (discovery.status): each instance's last read
//                                    and error word, the scan allow list, the source of truth's last import
// GET  /api/discovery/devices      → DeviceListView (discovery.devices), `?state=` limits it; cut to
//                                    the devices the caller may read
// GET  /api/discovery/devices/:key → DeviceView (discovery.device); unknown key is 404
// POST /api/discovery/observe      → DiscoveryStatusView (discovery.observe): reads the passive
//                                    instances now; a read, it changes nothing the operator owns
// POST /api/discovery/import       → DiscoveryStatusView (discovery.import): imports the source of
//                                    truth now (a read-only import); none configured: 409 unsupported
//
// With discovery off the lists are empty (`configured: false`) and the writes are 409
// `unsupported`.
import {
  DEVICE_STATES,
  type DeviceListView,
  deviceKeySchema,
  FORGET_DAYS_DEFAULT,
} from "@infra-plane/contracts";
import { GateError } from "@infra-plane/core";
import { Hono } from "hono";
import { allowOf } from "../auth/authorize.js";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

const notConfigured = (): GateError =>
  new GateError("unsupported", "Network discovery is not configured.");

export const discoveryRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/status", (c) =>
    audited(c, "discovery.status", {}, async () => {
      const discovery = c.get("services").discovery;
      if (!discovery) {
        return c.json({
          configured: false,
          instances: [],
          subnets: [],
          sourceOfTruth: null,
          counts: { unknown: 0, adopted: 0, ignored: 0 },
          forgetDays: FORGET_DAYS_DEFAULT,
        });
      }
      return c.json(await discovery.status());
    }),
  );

  r.get("/devices", (c) =>
    audited(c, "discovery.devices", { args: c.req.query() }, async () => {
      const discovery = c.get("services").discovery;
      if (!discovery) return c.json({ configured: false, devices: [] } satisfies DeviceListView);
      const state = c.req.query("state");
      if (state !== undefined && !(DEVICE_STATES as readonly string[]).includes(state)) {
        throw new GateError("bad-input", "state is unknown, adopted or ignored");
      }
      const allow = allowOf(c);
      const devices = [];
      for (const d of await discovery.devices(
        state ? { state: state as (typeof DEVICE_STATES)[number] } : undefined,
      )) {
        if (await allow(`device:${d.key}`)) devices.push(d);
      }
      return c.json({ configured: true, devices } satisfies DeviceListView);
    }),
  );

  r.get("/devices/:key", (c) => {
    const key = c.req.param("key");
    return audited(c, "discovery.device", { target: { device: key } }, async () => {
      const discovery = c.get("services").discovery;
      if (!discovery) throw new GateError("not-found", "no such device");
      const parsed = parseInput(deviceKeySchema, key);
      const device = await discovery.device(parsed);
      if (!device) throw new GateError("not-found", "no such device");
      return c.json(device);
    });
  });

  r.post("/observe", (c) =>
    audited(c, "discovery.observe", { kind: "read" }, async () => {
      const discovery = c.get("services").discovery;
      if (!discovery) throw notConfigured();
      await discovery.observeNow();
      return c.json(await discovery.status());
    }),
  );

  r.post("/import", (c) =>
    audited(c, "discovery.import", { kind: "read" }, async () => {
      const discovery = c.get("services").discovery;
      if (!discovery) throw notConfigured();
      const status = await discovery.importNow();
      if (status === null) {
        throw new GateError("unsupported", "No source of truth is configured.");
      }
      return c.json(await discovery.status());
    }),
  );

  return r;
};
