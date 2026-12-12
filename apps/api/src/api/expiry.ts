// Expiry watch (spec 065, ADR-0044). Operator session only; mounted under /api, so the write also
// passes the CSRF check. Every call writes one audit entry through `audited`.
//
// GET /api/expiry          → ExpiryReportView  (expiry.report): items soonest first with their
//                            Expiry state, tunnels with their Check state, each source's status
//                            and the windows in force
// GET /api/expiry/windows  → ExpiryWindowsView (expiry.windows): the effective windows, the file's
//                            baseline, the app's overrides and where each field comes from
// PUT /api/expiry/windows  → ExpiryWindowsView (expiry.windows_set), body `{ expectedVersion,
//                            windows }`; `windows: {}` clears the overrides. A stale version is 409
//                            `expiry.conflict` with the stored view in `details.current`.
//
// With no expiry source the report is empty (`configured: false`) and the page says it is not
// configured; the write is 409 `expiry.not_configured`. Nothing here contacts a source: readings
// are collected by the `expiry.collect` job.
import {
  type ExpiryReportView,
  type ExpiryWindowsView,
  expiryWindowsPutRequestSchema,
} from "@infra-plane/contracts";
import { GateError, isGateError, layerWindows } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

const DEFAULTS = layerWindows({}, {});

const emptyReport = (): ExpiryReportView => ({
  configured: false,
  readAt: null,
  items: [],
  tunnels: [],
  sources: [],
  windows: DEFAULTS.effective,
  tunnelDownAfterMinutes: 30,
});

const emptyWindows = (): ExpiryWindowsView => ({
  configured: false,
  version: null,
  effective: DEFAULTS.effective,
  baseline: DEFAULTS.baseline,
  overrides: {},
  sources: DEFAULTS.sources,
  tunnelDownAfterMinutes: 30,
  updatedAt: null,
  updatedBy: null,
});

export const expiryRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) =>
    audited(c, "expiry.report", {}, async () => {
      const expiry = c.get("services").expiry;
      return c.json(expiry ? await expiry.report() : emptyReport());
    }),
  );

  r.get("/windows", (c) =>
    audited(c, "expiry.windows", {}, async () => {
      const expiry = c.get("services").expiry;
      return c.json(expiry ? await expiry.windows() : emptyWindows());
    }),
  );

  r.put("/windows", async (c) => {
    const body = await readBody(c);
    // The audit arguments name the version only, never the values.
    const args = { expectedVersion: asRecord(body).expectedVersion };
    return audited(
      c,
      "expiry.windows_set",
      { target: { windows: "expiry" }, args },
      async (actor) => {
        const { expectedVersion, windows } = parseInput(expiryWindowsPutRequestSchema, body);
        const expiry = c.get("services").expiry;
        if (!expiry)
          throw new GateError("expiry.not_configured", "No expiry source is configured.");
        try {
          return c.json(await expiry.setWindows(actor, windows, expectedVersion));
        } catch (err) {
          if (!isGateError(err) || err.code !== "expiry.conflict") throw err;
          const current = await expiry.windows().catch(() => null);
          throw new GateError(err.code, err.message, { current });
        }
      },
    );
  });

  return r;
};
