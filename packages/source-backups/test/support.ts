import type { Backup, BackupState, ServedProof, SubjectKey, SubjectState } from "@infra-plane/core";

export const NOW = new Date("2026-12-09T10:00:00Z");

const backup = (subject: SubjectKey, over: Partial<Backup> = {}): Backup => ({
  id: `b-${subject}`,
  sourceName: "hypervisor",
  subject,
  at: new Date("2026-12-09T02:00:00Z"),
  outcome: "ok",
  sizeBytes: 5 * 1024 ** 3,
  verification: { state: "verified", reason: null, checkedAt: NOW },
  ...over,
});

const proof: ServedProof = {
  id: "urn:infra-plane:restore-proof:1",
  version: 1,
  createdAt: NOW,
  subject: "vm:9002",
  backupSourceName: "hypervisor",
  backupId: "b-vm:9002",
  backupAt: new Date("2026-12-09T02:00:00Z"),
  performedAt: new Date("2026-12-08T12:00:00Z"),
  restoredTo: "scratch-vm",
  checks: "row counts match",
  outcome: "passed",
  evidence: "",
  author: { kind: "operator", actor: "op" },
  backupGone: false,
} as ServedProof;

const state = (
  key: SubjectKey,
  kind: "vm" | "service",
  name: string,
  over: Partial<SubjectState<ServedProof>> = {},
): SubjectState<ServedProof> => {
  const b = backup(key);
  return {
    subject: {
      key,
      kind,
      name,
      intervalHours: 24,
      graceRatio: 0.5,
      notBackedUp: null,
      origin: kind === "vm" ? "inventory" : "declared",
    },
    newest: b,
    recent: [b],
    sizeTrend: [b.sizeBytes ?? 0],
    proof: { newestPassed: null, newest: null, ageDays: null },
    jobs: [],
    flags: [],
    stale: false,
    ...over,
  };
};

export const makeState = (): BackupState => ({
  sources: [
    { name: "hypervisor", kind: "hypervisor", reachable: true, lastReadAt: NOW, error: null },
    { name: "archive", kind: "archive", reachable: false, lastReadAt: null, error: "mount gone" },
  ],
  subjects: [
    state("vm:9001", "vm", "demo-web", {
      newest: null,
      recent: [],
      flags: ["no-backup", "unproven"],
    }),
    state("vm:9002", "vm", "demo-db", {
      proof: { newestPassed: proof, newest: proof, ageDays: 1 },
    }),
    state("service:media", "service", "media", { flags: ["overdue"], stale: true }),
  ],
  readAt: NOW,
});
