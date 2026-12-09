// Read-only audit tools (T083): query_audit and verify_audit. Same filters and bodies as
// GET /api/audit and POST /api/audit/verify. `outcome` is a plain string so a bad value reaches
// the shared validator and is refused AND audited (a schema enum would reject it unaudited).
import { AUDIT_OUTCOMES, isGateError } from "@infra-plane/core";
import { z } from "zod";
import { parseAuditQuery, runAuditQuery } from "../../api/audit.js";
import type { AppServices } from "../../env.js";
import { type AuditedToolHost, registerAuditedTool, ToolRefusal } from "../server.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

export const registerAuditTools = (host: AuditedToolHost, services: AppServices): void => {
  registerAuditedTool(
    host,
    "query_audit",
    {
      description:
        "Queries the audit log, newest first, 50 per page. Filters: from/to (ISO-8601), actor " +
        "(actorKey: operator:<issuer>|<subject>, agent:<keyId>, system, anonymous), vmid, " +
        `outcome (${AUDIT_OUTCOMES.join(", ")}), planId. Pass nextCursor back as cursor.`,
      inputSchema: z.object({
        from: z.string().optional(),
        to: z.string().optional(),
        actor: z.string().optional(),
        vmid: z.number().int().positive().optional(),
        outcome: z.string().optional(),
        planId: z.string().optional(),
        cursor: z.string().optional(),
      }),
      annotations: READ_ONLY,
    },
    async (args) => {
      try {
        return await runAuditQuery(services, parseAuditQuery(args));
      } catch (err) {
        if (isGateError(err)) throw new ToolRefusal(`${err.code}: ${err.message}`);
        throw err;
      }
    },
  );

  registerAuditedTool(
    host,
    "verify_audit",
    {
      description:
        "Verifies the audit hash chain. Returns { intact: true } or { intact: false, " +
        "firstBrokenSeq, reason } naming the first entry that was altered or removed.",
      annotations: READ_ONLY,
    },
    async () => ({ ...(await services.audit.verify()) }),
  );
};
