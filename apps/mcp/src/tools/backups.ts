// Read-only backup tools (spec 030): list_backups and get_backup_subject. They serve the same
// bodies as GET /api/backups and GET /api/backups/subjects/:key. There is deliberately NO tool
// that records a restore proof (FR-018): a proof is an operator's attestation, made in the UI.
// A GateError (bad key, unknown subject, unreadable store) becomes a ToolRefusal.
import { subjectKeySchema } from "@infra-plane/contracts";
import { backupStateJson, isGateError, subjectDetailJson } from "@infra-plane/core";
import { z } from "zod";
import type { McpServices } from "../env.js";
import { type AuditedToolHost, refusalOf, registerAuditedTool } from "../server.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

export const registerBackupTools = (host: AuditedToolHost, services: McpServices): void => {
  registerAuditedTool(
    host,
    "list_backups",
    {
      description:
        "Lists backup state per subject (VMs and declared services): flags such as no-backup, " +
        "overdue, verification-failed, size-drop, unproven and proof-stale, the newest backups, " +
        "restore-proof age, and each backup source's reachability. Flagged subjects come first. " +
        "Set flaggedOnly to list only subjects that carry a flag.",
      inputSchema: z.object({
        flaggedOnly: z.boolean().optional().describe("Only subjects that carry at least one flag."),
      }),
      annotations: READ_ONLY,
      target: (a) => (a.flaggedOnly ? { flaggedOnly: true } : null),
    },
    async ({ flaggedOnly }) => {
      const { backups } = services;
      if (backups.state().readAt === null) await backups.refreshNow().catch(() => undefined);
      const state = backups.state();
      return {
        ...backupStateJson(
          flaggedOnly
            ? { ...state, subjects: state.subjects.filter((s) => s.flags.length > 0) }
            : state,
        ),
      };
    },
  );

  registerAuditedTool(
    host,
    "get_backup_subject",
    {
      description:
        "Reads one subject's backups: its state and flags, the recent backups with " +
        "verification, and every restore proof. The key is vm:<vmid> or service:<name>.",
      inputSchema: z.object({
        key: subjectKeySchema.describe("The subject key, vm:<vmid> or service:<name>."),
      }),
      annotations: READ_ONLY,
      target: (a) => ({ key: a.key }),
    },
    async ({ key }) => {
      try {
        return { ...subjectDetailJson(await services.backups.subject(key)) };
      } catch (err) {
        if (isGateError(err)) throw refusalOf(err);
        throw err;
      }
    },
  );
};
