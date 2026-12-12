// Backups on the wire (spec 030): backup state, subject detail and restore proofs.
import { z } from "zod";

export const SUBJECT_KINDS = ["vm", "service"] as const;
export const SUBJECT_ORIGINS = ["inventory", "declared", "undeclared", "orphaned"] as const;
export const BACKUP_OUTCOMES = ["ok", "failed", "in-progress"] as const;
export const VERIFICATION_STATES = ["verified", "failed", "unverified", "pending"] as const;
export const BACKUP_SOURCE_KINDS = ["hypervisor", "archive"] as const;
/** Ordered by severity: the first flag a subject carries is the one the page leads with. */
export const BACKUP_FLAGS = [
  "no-backup",
  "restore-failed",
  "verification-failed",
  "overdue",
  "unscheduled",
  "size-drop",
  "unproven",
  "proof-stale",
] as const;
export const BACKUP_JOB_SELECTIONS = ["all", "list", "pool", "other"] as const;
export const PROOF_OUTCOMES = ["passed", "failed"] as const;

/** `vm:<vmid>` or `service:<name>`: the kind keeps a VM and a service of one name apart. */
export const subjectKeySchema = z.string().regex(/^(vm:[1-9][0-9]*|service:.+)$/);
export type SubjectKeyView = z.infer<typeof subjectKeySchema>;

export const subjectKindSchema = z.enum(SUBJECT_KINDS);
export const subjectOriginSchema = z.enum(SUBJECT_ORIGINS);
export const backupFlagSchema = z.enum(BACKUP_FLAGS);
export type BackupFlag = z.infer<typeof backupFlagSchema>;

export const verificationSchema = z.object({
  state: z.enum(VERIFICATION_STATES),
  reason: z.string().nullable(),
  checkedAt: z.string().nullable(),
});
export type VerificationView = z.infer<typeof verificationSchema>;

export const backupSchema = z.object({
  id: z.string(),
  sourceName: z.string(),
  subject: subjectKeySchema,
  at: z.string(),
  outcome: z.enum(BACKUP_OUTCOMES),
  sizeBytes: z.number().nullable(),
  verification: verificationSchema,
});
export type BackupView = z.infer<typeof backupSchema>;

export const subjectSchema = z.object({
  key: subjectKeySchema,
  kind: subjectKindSchema,
  name: z.string(),
  intervalHours: z.number(),
  graceRatio: z.number(),
  notBackedUp: z.string().nullable(),
  origin: subjectOriginSchema,
});
export type SubjectView = z.infer<typeof subjectSchema>;

/** Author of a restore proof: an operator, or (spec 049) a restore drill and the plan that ran it. */
export const proofAuthorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("operator"), actor: z.string() }),
  z.object({ kind: z.literal("drill"), planId: z.string() }),
]);
export type ProofAuthorView = z.infer<typeof proofAuthorSchema>;

export const restoreProofSchema = z.object({
  id: z.string(),
  version: z.number(),
  createdAt: z.string(),
  subject: subjectKeySchema,
  backupSourceName: z.string(),
  backupId: z.string(),
  backupAt: z.string(),
  performedAt: z.string(),
  restoredTo: z.string().max(200),
  checks: z.string().max(2000),
  outcome: z.enum(PROOF_OUTCOMES),
  evidence: z.string().max(10000),
  author: proofAuthorSchema,
  /** True when the proven backup no longer exists at its source (FR-020). Set when read, not stored. */
  backupGone: z.boolean().optional(),
});
export type RestoreProofView = z.infer<typeof restoreProofSchema>;

export const proofSummarySchema = z.object({
  newestPassed: restoreProofSchema.nullable(),
  newest: restoreProofSchema.nullable(),
  ageDays: z.number().nullable(),
});
export type ProofSummaryView = z.infer<typeof proofSummarySchema>;

/** A scheduled backup job that lists a subject (spec 109): display fields only. */
export const backupJobSchema = z.object({
  id: z.string(),
  sourceName: z.string(),
  enabled: z.boolean(),
  /** The source's own text, for example a calendar event. */
  schedule: z.string(),
  storage: z.string().nullable(),
  retention: z.string().nullable(),
  selection: z.enum(BACKUP_JOB_SELECTIONS),
});
export type BackupJobView = z.infer<typeof backupJobSchema>;

export const subjectStateSchema = z.object({
  subject: subjectSchema,
  newest: backupSchema.nullable(),
  /** Newest first, at most 20. */
  recent: z.array(backupSchema),
  /** Sizes of up to 10 recent successful backups, oldest first. */
  sizeTrend: z.array(z.number()),
  proof: proofSummarySchema,
  /** The jobs that list this subject, disabled ones included (spec 109). Absent: none. */
  jobs: z.array(backupJobSchema).optional(),
  flags: z.array(backupFlagSchema),
  /** True when any source contributing to this subject is unreachable. */
  stale: z.boolean(),
});
export type SubjectStateView = z.infer<typeof subjectStateSchema>;

export const sourceStateSchema = z.object({
  name: z.string(),
  kind: z.enum(BACKUP_SOURCE_KINDS),
  reachable: z.boolean(),
  lastReadAt: z.string().nullable(),
  error: z.string().nullable(),
  /** True when the source reports its scheduled jobs; absent or false: schedules are not known (spec 109). */
  schedules: z.boolean().optional(),
});
export type SourceStateView = z.infer<typeof sourceStateSchema>;

/** GET /api/backups, the SSE `snapshot` and `change` payloads, and the `list_backups` tool. */
export const backupStateSchema = z.object({
  sources: z.array(sourceStateSchema),
  /** Ordered by flags, most severe first. */
  subjects: z.array(subjectStateSchema),
  readAt: z.string().nullable(),
});
export type BackupStateView = z.infer<typeof backupStateSchema>;

/** GET /api/backups/subjects/:key and the `get_backup_subject` tool. */
export const subjectDetailSchema = z.object({
  subject: subjectSchema,
  state: subjectStateSchema,
  recent: z.array(backupSchema),
  proofs: z.array(restoreProofSchema),
});
export type SubjectDetailView = z.infer<typeof subjectDetailSchema>;

/** POST /api/backups/subjects/:key/proofs. The server fills id, author, createdAt and backupAt. */
export const recordProofRequestSchema = z.object({
  backupSourceName: z.string().min(1),
  backupId: z.string().min(1),
  performedAt: z.string(),
  restoredTo: z.string().min(1).max(200),
  checks: z.string().min(1).max(2000),
  outcome: z.enum(PROOF_OUTCOMES),
  evidence: z.string().max(10000),
});
export type RecordProofRequest = z.infer<typeof recordProofRequestSchema>;

/** `:key` of /api/backups/subjects/:key. */
export const subjectKeyParamSchema = z.object({ key: subjectKeySchema });

/** GET /api/backups/capabilities: what the hypervisor can do for backups (FR-026). */
export const backupCapabilitiesSchema = z.object({ backupsCreate: z.boolean() });
export type BackupCapabilitiesView = z.infer<typeof backupCapabilitiesSchema>;
