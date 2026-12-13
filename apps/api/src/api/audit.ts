// Audit review (T083, US5, FR-017, FR-019). Operator session only; mounted under /api.
//
// GET  /api/audit          ?from&to&actor&vmid&outcome&planId&surface&kind&cursor
//                          → { entries: AuditEntryJson[], nextCursor }, newest first   (query_audit)
// POST /api/audit/verify   → { intact: true } | { intact: false, firstBrokenSeq, reason } (verify_audit)
//
// GET  /api/audit/export   ?from&to&fromSeq&toSeq&actor&vmid&outcome&planId&surface&kind
//                          → OTLP/HTTP JSON of the matching rows as OpenTelemetry GenAI spans, at most
//                            10,000 rows (ADR-0111). Same rights as reading the audit log: under
//                            Cedar a person gets spans only for rows they may read. Headers say how
//                            many rows were exported and where to continue when the cap was hit.
//
// Filters are exact matches the record store applies (actor → actorKey, vmid, outcome, planId)
// plus a createdAt range (kind: read or change, spec 101); nothing is post-filtered. Reading the audit log is itself audited.
// The MCP tools query_audit and verify_audit share parseAuditQuery and runAuditQuery (core).

import {
  AUDIT_EXPORT_MAX_ROWS,
  auditExportQuerySchema,
  auditQuerySchema,
  type DeepReadonly,
  type VerifyResult,
} from "@infra-plane/contracts";
import {
  filterAuditEntries,
  GateError,
  parseAuditQuery,
  projectAuditSpans,
  readAuditRange,
  runAuditQuery,
  toOtlpJson,
} from "@infra-plane/core";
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

  r.get("/export", async (c) => {
    const raw = c.req.query();
    return audited(c, "export_audit_spans", { args: raw }, async (_actor, produced) => {
      const { fromSeq, toSeq, ...rest } = parseInput(auditExportQuerySchema, raw);
      const seq = (name: string, v: string | undefined): number | undefined => {
        if (v === undefined || v === "") return undefined;
        if (!/^\d+$/.test(v)) throw new GateError("bad-input", `${name} must be a whole number`);
        return Number(v);
      };
      const { filter } = parseAuditQuery(rest);
      const from = seq("fromSeq", fromSeq);
      const to = seq("toSeq", toSeq);
      const services = c.get("services");
      const range = await readAuditRange(
        services.store,
        {
          filter,
          ...(from === undefined ? {} : { fromSeq: from }),
          ...(to === undefined ? {} : { toSeq: to }),
        },
        AUDIT_EXPORT_MAX_ROWS,
      );
      const entries = await filterAuditEntries(range.entries, allowOf(c));
      const exporter = services.auditExport;
      const spans = projectAuditSpans(entries, exporter?.projectOptions() ?? {});
      const body = toOtlpJson(spans, { serviceName: exporter?.resourceName() ?? "infra-plane" });
      produced.args = { rows: entries.length, truncated: range.truncated };
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "Content-Disposition": 'attachment; filename="audit-spans.json"',
        "Cache-Control": "no-store",
        "X-Export-Rows": String(entries.length),
        "X-Export-Spans": String(spans.length),
        "X-Export-Limit": String(AUDIT_EXPORT_MAX_ROWS),
        "X-Export-Truncated": String(range.truncated),
        ...(range.nextToSeq === null ? {} : { "X-Export-Next-To-Seq": String(range.nextToSeq) }),
      };
      return new Response(JSON.stringify(body), { status: 200, headers });
    });
  });

  r.post("/verify", async (c) =>
    audited(c, "verify_audit", { kind: "read" }, async () =>
      c.json((await c.get("services").audit.verify()) satisfies DeepReadonly<VerifyResult>),
    ),
  );

  return r;
};
