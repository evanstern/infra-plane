// Read-only backup operations (spec 030): list_backups and get_backup_subject. They serve the
// same bodies as GET /api/backups and GET /api/backups/subjects/:key. There is deliberately NO
// operation that records a restore proof (FR-018): a proof is an operator's attestation, made in
// the UI. A GateError (bad key, unknown subject, unreadable store) becomes an OperationRefusal.
import { subjectKeySchema } from "@infra-plane/contracts";
import { z } from "zod";
import { isGateError } from "../../domain/plan.js";
import { backupStateJson, subjectDetailJson } from "../surface-views.js";
import { getBackupSubjectDisplay, listBackupsDisplay } from "./displays.js";
import { defineOperation } from "./registry.js";
import { refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

export const listBackups = defineOperation({
  id: "list_backups",
  description:
    "Lists backup state per subject (VMs and declared services): flags such as no-backup, " +
    "overdue, unscheduled (no enabled backup job covers a VM), verification-failed, size-drop, unproven and proof-stale, the newest backups, " +
    "restore-proof age, and each backup source's reachability. Flagged subjects come first. " +
    "Set flaggedOnly to list only subjects that carry a flag.",
  input: z.object({
    flaggedOnly: z.boolean().optional().describe("Only subjects that carry at least one flag."),
  }),
  effect: "read",
  display: listBackupsDisplay,
  hints: READ_ONLY,
  audit: { target: (a) => (a.flaggedOnly ? { flaggedOnly: true } : null) },
  evidence: {
    target: (a) => (a.flaggedOnly ? "flagged subjects" : "all subjects"),
    asOf: (r) => (typeof r.readAt === "string" ? r.readAt : null),
  },
  run: async ({ services }, { flaggedOnly }) => {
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
});

export const getBackupSubject = defineOperation({
  id: "get_backup_subject",
  description:
    "Reads one subject's backups: its state and flags, the recent backups with " +
    "verification, and every restore proof. The key is vm:<vmid> or service:<name>.",
  input: z.object({
    key: subjectKeySchema.describe("The subject key, vm:<vmid> or service:<name>."),
  }),
  effect: "read",
  display: getBackupSubjectDisplay,
  hints: READ_ONLY,
  audit: { target: (a) => ({ key: a.key }) },
  evidence: { target: (a) => a.key },
  run: async ({ services }, { key }) => {
    try {
      return { ...subjectDetailJson(await services.backups.subject(key)) };
    } catch (err) {
      if (isGateError(err)) throw refusalOf(err);
      throw err;
    }
  },
});
