// Audit export settings (spec 123, ADR-0111), after wikis (spec 121) and host access (spec 064).
// Operator session only; mounted under /api, so every write also passes the CSRF check. Every call
// writes one audit entry through `audited`; the audit arguments name the version, never a header
// value (a header holds a secret reference, not a value).
//
// GET    /api/audit-export → AuditExportView  (audit_export.status): the settings and where each
//                            comes from, each header by reference name with set or missing, the
//                            cursor, the last push and the last error
// PUT    /api/audit-export → AuditExportView  (audit_export.set), body: the fields and
//                            `expectedVersion` (null creates)
// DELETE /api/audit-export → { removed, settings } (audit_export.reset)
//
// A stale version is 409 `audit_export.conflict` with the stored settings in `details.current`.
// The download is GET /api/audit/export (see audit.ts).
import {
  auditExportPutRequestSchema,
  auditExportVersionRequestSchema,
} from "@infra-plane/contracts";
import { GateError, isGateError } from "@infra-plane/core";
import { Hono } from "hono";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

export const auditExportRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  const serviceOf = (c: { get(k: "services"): ApiEnv["Variables"]["services"] }) => {
    const s = c.get("services").auditExport;
    if (!s) throw new GateError("unsupported", "Audit export is not configured.");
    return s;
  };

  r.get("/", (c) =>
    audited(c, "audit_export.status", {}, async () => c.json(await serviceOf(c).status())),
  );

  r.put("/", async (c) => {
    const body = await readBody(c);
    const args = { expectedVersion: asRecord(body).expectedVersion };
    return audited(
      c,
      "audit_export.set",
      { target: { setting: "audit-export" }, args },
      async (actor) => {
        const { expectedVersion, ...fields } = parseInput(auditExportPutRequestSchema, body);
        const service = serviceOf(c);
        try {
          return c.json(await service.set(actor, fields, expectedVersion));
        } catch (err) {
          if (!isGateError(err) || err.code !== "audit_export.conflict") throw err;
          const current = await service.status().catch(() => null);
          throw new GateError(err.code, err.message, { current });
        }
      },
    );
  });

  r.delete("/", async (c) => {
    const body = await readBody(c);
    const args = { expectedVersion: asRecord(body).expectedVersion };
    return audited(
      c,
      "audit_export.reset",
      { target: { setting: "audit-export" }, args },
      async (actor) => {
        const { expectedVersion } = parseInput(auditExportVersionRequestSchema, body);
        const res = await serviceOf(c).reset(actor, expectedVersion);
        return c.json({ removed: res.removed, settings: res.settings });
      },
    );
  });

  return r;
};
