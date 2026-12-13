// Audit review (T083, US5, FR-017, FR-019). Operator session only; mounted under /api.
//
// GET  /api/audit          ?from&to&actor&vmid&outcome&planId&surface&kind&cursor
//                          → { entries: AuditEntryJson[], nextCursor }, newest first   (query_audit)
// POST /api/audit/verify   → { intact: true } | { intact: false, firstBrokenSeq, reason } (verify_audit)
//
// Filters are exact matches the record store applies (actor → actorKey, vmid, outcome, planId)
// plus a createdAt range (kind: read or change, spec 101); nothing is post-filtered. Reading the audit log is itself audited.
// The MCP tools query_audit and verify_audit share parseAuditQuery and runAuditQuery (core).

import { auditQuerySchema, type DeepReadonly, type VerifyResult } from "@infra-plane/contracts";
import { filterAuditEntries, parseAuditQuery, runAuditQuery } from "@infra-plane/core";
import { Hono } from "hono";
import { allowOf } from "../auth/authorize.js";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

export const auditRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", async (c) => {
    const raw = c.req.query();
    return audited(c, "query_audit", { args: raw }, async () => {
      const page = await runAuditQuery(
        c.get("services"),
        parseAuditQuery(parseInput(auditQuerySchema, raw)),
      );
      return c.json({ ...page, entries: await filterAuditEntries(page.entries, allowOf(c)) });
    });
  });

  r.post("/verify", async (c) =>
    audited(c, "verify_audit", { kind: "read" }, async () =>
      c.json((await c.get("services").audit.verify()) satisfies DeepReadonly<VerifyResult>),
    ),
  );

  return r;
};
