// Read-only audit operations (T083): query_audit and verify_audit. Same filters and bodies as
// GET /api/audit and POST /api/audit/verify. `outcome` is a plain string so a bad value reaches
// the shared validator and is refused AND audited (a schema enum would reject it unaudited).

import { z } from "zod";
import { AUDIT_KINDS, AUDIT_SURFACES } from "../../domain/audit.js";

/**
 * The outcomes the tool description names. The MCP tool list is pinned by golden files, and
 * `input_required` (a gateway multi round-trip hop, spec 175) is filterable without being named
 * here; naming it moves the golden and belongs to a change that does that on purpose.
 */
const DESCRIBED_OUTCOMES = ["allowed", "refused", "succeeded", "failed", "unknown"] as const;

import { isGateError } from "../../domain/plan.js";
import { filterAuditEntries } from "../authz/filters.js";
import { parseAuditQuery, runAuditQuery } from "../surface-views.js";
import { defineOperation } from "./registry.js";
import { refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

export const queryAudit = defineOperation({
  id: "query_audit",
  description:
    "Queries the audit log, newest first, 50 per page. Filters: from/to (ISO-8601), actor " +
    "(actorKey: operator:<issuer>|<subject>, agent:<keyId>, system, anonymous), vmid, " +
    `outcome (${DESCRIBED_OUTCOMES.join(", ")}), planId, surface (${AUDIT_SURFACES.join(", ")}; "gateway" is the MCP gateway), ` +
    `kind (${AUDIT_KINDS.join(", ")}; entries written before kind existed carry neither). Pass nextCursor back as cursor.`,
  input: z.object({
    from: z.string().optional(),
    to: z.string().optional(),
    actor: z.string().optional(),
    vmid: z.number().int().positive().optional(),
    outcome: z.string().optional(),
    planId: z.string().optional(),
    surface: z.string().optional(),
    kind: z.string().optional(),
    cursor: z.string().optional(),
  }),
  effect: "read",
  hints: READ_ONLY,
  scopeFilter: async (r, allow) => ({
    ...r,
    entries: await filterAuditEntries(r.entries as Parameters<typeof filterAuditEntries>[0], allow),
  }),
  run: async ({ services }, args) => {
    try {
      return { ...(await runAuditQuery(services, parseAuditQuery(args))) };
    } catch (err) {
      if (isGateError(err)) throw refusalOf(err);
      throw err;
    }
  },
});

export const verifyAudit = defineOperation({
  id: "verify_audit",
  description:
    "Verifies the audit hash chain. Returns { intact: true } or { intact: false, " +
    "firstBrokenSeq, reason } naming the first entry that was altered or removed.",
  input: z.object({}),
  effect: "read",
  hints: READ_ONLY,
  run: async ({ services }) => ({ ...(await services.audit.verify()) }),
});
