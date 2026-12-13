// Fixtures for the Inbox tests: backup states built from the real flag rules, and plan records.
import type { BackupState, ServedProof } from "../../src/app/backups.js";
import type { CollectContext } from "../../src/app/inbox/types.js";
import {
  type Backup,
  computeSubjectState,
  type Subject,
  type SubjectState,
} from "../../src/domain/backups.js";
import type { PlanRecord } from "../../src/domain/plan.js";

export const NOW = new Date("2026-12-11T12:00:00.000Z");
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const ago = (ms: number): Date => new Date(NOW.getTime() - ms);

export const vmSubject = (vmid: number, name = `vm-${vmid}`): Subject => ({
  key: `vm:${vmid}`,
  kind: "vm",
  name,
  intervalHours: 24,
  graceRatio: 0.5,
  notBackedUp: null,
  origin: "inventory",
});

export const serviceSubject = (name: string): Subject => ({
  key: `service:${name}`,
  kind: "service",
  name,
  intervalHours: 24,
  graceRatio: 0.5,
  notBackedUp: null,
  origin: "declared",
});

export const backup = (
  id: string,
  subject: Subject,
  at: Date,
  over: Partial<Backup> = {},
): Backup => ({
  id,
  sourceName: "archive-example-01",
  subject: subject.key,
  at,
  outcome: "ok",
  sizeBytes: 1000,
  verification: { state: "unverified", reason: null, checkedAt: null },
  ...over,
});

export const proof = (
  id: string,
  subject: Subject,
  performedAt: Date,
  outcome: "passed" | "failed" = "passed",
): ServedProof => ({
  id,
  version: 1,
  createdAt: performedAt,
  subject: subject.key,
  backupSourceName: "archive-example-01",
  backupId: "b",
  backupAt: performedAt,
  performedAt,
  restoredTo: "scratch",
  checks: "boots",
  outcome,
  evidence: "ok",
  author: { kind: "operator", actor: "op" },
  backupGone: false,
});

export const subjectState = (
  subject: Subject,
  backups: Backup[],
  proofs: ServedProof[] = [],
  over: { stale?: boolean; now?: Date; unscheduled?: boolean } = {},
): SubjectState<ServedProof> =>
  computeSubjectState({
    subject,
    backups,
    proofs,
    now: over.now ?? NOW,
    proofMaxAgeDays: 180,
    stale: over.stale ?? false,
    ...(over.unscheduled === undefined ? {} : { unscheduled: over.unscheduled }),
  });

export const backupState = (
  subjects: SubjectState<ServedProof>[],
  sources: BackupState["sources"] = [
    {
      name: "archive-example-01",
      kind: "archive",
      reachable: true,
      lastReadAt: ago(HOUR),
      error: null,
    },
  ],
): BackupState => ({ sources, subjects, readAt: ago(HOUR) });

export const emptyBackups = (): BackupState => ({ sources: [], subjects: [], readAt: ago(HOUR) });

export const pendingPlan = (id: string, over: Partial<PlanRecord> = {}): PlanRecord =>
  ({
    id,
    version: 1,
    createdAt: ago(2 * HOUR),
    action: "vm.backup",
    target: { adapter: "stub", node: "node-a", vmid: 101, name: "web-01" },
    vmid: 101,
    params: {},
    status: "pending",
    expiresAt: "2026-12-11T14:20:00.000Z",
    updatedAt: ago(2 * HOUR).toISOString(),
    ...over,
  }) as unknown as PlanRecord;

export const ctxOf = (over: Partial<CollectContext> = {}): CollectContext => ({
  now: NOW,
  backups: emptyBackups(),
  inventory: { nodes: [], vms: [], confirmedAt: ago(HOUR), stale: false },
  pendingPlans: [],
  ...over,
});
