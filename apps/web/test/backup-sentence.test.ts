// Spec 157 T001: the one sentence on top of the Backups tab, built from the loaded data.
import type { RestoreProofView } from "@infra-plane/contracts";
import { backupRecent, backupSubjects } from "@infra-plane/ui/lib/fixtures";
import { describe, expect, it } from "vitest";
import { type BackupSentenceInput, backupSentence, sentenceText } from "../app/lib/backup-sentence";

const NOW_MS = Date.parse("2026-12-10T03:00:00Z");
const state = backupSubjects[2];
if (!state) throw new Error("fixture missing");

const proof = (over: Partial<RestoreProofView> = {}): RestoreProofView => ({
  id: "p1",
  version: 1,
  createdAt: "2026-12-09T03:00:00Z",
  subject: "vm:9001",
  backupSourceName: "hypervisor",
  backupId: "b1",
  backupAt: "2026-12-09T03:00:00Z",
  performedAt: "2026-12-07T03:00:00Z",
  restoredTo: "scratch",
  checks: "booted",
  outcome: "passed",
  evidence: "",
  author: { kind: "operator", actor: "demo-operator" },
  ...over,
});

const input = (over: Partial<BackupSentenceInput> = {}): BackupSentenceInput => ({
  subject: state.subject,
  state,
  recent: backupRecent,
  proofs: [],
  drillProof: null,
  nowMs: NOW_MS,
  ...over,
});
const text = (over: Partial<BackupSentenceInput> = {}) => sentenceText(backupSentence(input(over)));

describe("backupSentence", () => {
  it("says a scheduled subject is backed up, when the last backup was, and when a restore was proved", () => {
    const s = text({ proofs: [proof()] });
    expect(s).toContain("Backed up on a schedule: 02:00.");
    expect(s).toContain("The last backup is from 1d 0h ago, ");
    expect(s).toContain("A restore was last proved 3d 0h ago.");
  });

  it("says plainly when the subject is not backed up on a schedule", () => {
    const unscheduled = { ...state, jobs: [], flags: ["unscheduled" as const] };
    expect(text({ state: unscheduled })).toContain("Not backed up on a schedule.");
  });

  it("names the declared reason when a subject is deliberately not backed up", () => {
    const subject = { ...state.subject, notBackedUp: "a scratch VM" };
    expect(text({ subject, state: { ...state, subject, jobs: [] } })).toContain(
      "Not backed up: a scratch VM.",
    );
  });

  it("says no backup has been seen", () => {
    expect(text({ recent: [], state: { ...state, newest: null } })).toContain(
      "No backup has been seen.",
    );
  });

  it("says no restore has been proved yet when there is no proof", () => {
    expect(text()).toContain("No restore has been proved yet.");
  });

  it("uses the newest of the proofs and the latest drill's proof", () => {
    const s = text({
      proofs: [proof({ performedAt: "2026-12-01T03:00:00Z" })],
      drillProof: { performedAt: "2026-12-10T02:00:00Z", outcome: "passed" },
    });
    expect(s).toContain("A restore was last proved 1h 0m ago.");
  });

  it("says in words that the last restore failed", () => {
    const s = text({
      proofs: [proof({ outcome: "failed" })],
      state: { ...state, flags: ["restore-failed"] },
    });
    expect(s).toContain("The last restore proof failed 3d 0h ago.");
    expect(s.match(/restore/gi)?.length).toBeLessThan(5);
  });

  it("says in words that the store's check failed, the backup is overdue, the size dropped, the proof is old and a source is unreachable", () => {
    const flags: (typeof state.flags)[number][] = [
      "verification-failed",
      "overdue",
      "size-drop",
      "proof-stale",
    ];
    const s = text({ state: { ...state, stale: true, flags } });
    expect(s).toContain("The store's check of the last backup failed.");
    expect(s).toContain("The last backup is overdue.");
    expect(s).toContain("much smaller");
    expect(s).toContain("old");
    expect(s).toContain("could not be reached");
  });

  it("says a failed or running last backup in words", () => {
    const failed = { ...(backupRecent[0] as object), outcome: "failed" } as never;
    expect(text({ recent: [failed] })).toContain("The last backup failed ");
    const running = { ...(backupRecent[0] as object), outcome: "in-progress" } as never;
    expect(text({ recent: [running] })).toContain("A backup is running now.");
  });

  it("marks the figures as strong parts", () => {
    const parts = backupSentence(input({ proofs: [proof()] }));
    expect(parts.filter((p) => p.strong).map((p) => p.text)).toContain("3d 0h ago");
  });
});
