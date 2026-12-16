// Spec 158: backup flags in words, most urgent first.
import { backupSubjects } from "@infra-plane/ui/lib/fixtures";
import { describe, expect, it } from "vitest";
import { backupFlagWords, backupProofWords } from "../app/lib/backup-flags-words";

const NOW = Date.parse("2026-12-09T12:00:00Z");
const base = backupSubjects[2];
if (!base) throw new Error("fixture missing");
const row = (over: Partial<typeof base>) => ({ ...base, ...over });

describe("backupFlagWords", () => {
  it("is empty for a subject with no flags", () => {
    expect(backupFlagWords(row({ flags: [] }), NOW)).toBe("");
  });
  it("says no backup yet when no good backup exists", () => {
    expect(backupFlagWords(row({ flags: ["no-backup"], newest: null, recent: [] }), NOW)).toBe(
      "No backup yet.",
    );
  });
  it("counts the days since the last good backup", () => {
    const old = { ...(base.newest as NonNullable<typeof base.newest>), at: "2026-12-06T12:00:00Z" };
    expect(backupFlagWords(row({ flags: ["no-backup"], newest: old, recent: [old] }), NOW)).toBe(
      "No backup in 3 days.",
    );
  });
  it("names each flag in plain words", () => {
    expect(backupFlagWords(row({ flags: ["restore-failed"] }), NOW)).toBe(
      "The last restore failed.",
    );
    expect(backupFlagWords(row({ flags: ["verification-failed"] }), NOW)).toBe(
      "The store's check failed.",
    );
    expect(backupFlagWords(row({ flags: ["overdue"] }), NOW)).toBe("The next backup is overdue.");
    expect(backupFlagWords(row({ flags: ["unscheduled"] }), NOW)).toBe("Not on a schedule.");
    expect(backupFlagWords(row({ flags: ["size-drop"] }), NOW)).toBe(
      "The last backup is much smaller than before.",
    );
    expect(backupFlagWords(row({ flags: ["unproven"] }), NOW)).toBe("Never restored.");
  });
  it("says how old a stale restore proof is", () => {
    const proof = { ...base.proof, ageDays: 194.4 };
    expect(backupFlagWords(row({ flags: ["proof-stale"], proof }), NOW)).toBe(
      "Its restore was last proved 194 days ago.",
    );
  });
  it("joins several flags into one sentence, in severity order", () => {
    expect(
      backupFlagWords(row({ flags: ["unproven", "verification-failed", "unscheduled"] }), NOW),
    ).toBe("The store's check failed. Not on a schedule. Never restored.");
  });
});

describe("backupProofWords", () => {
  it("says never when no restore was ever recorded", () => {
    expect(backupProofWords({ ...base.proof, newestPassed: null, newest: null }, NOW)).toBe(
      "never",
    );
  });
  it("says how long ago a pass was", () => {
    expect(backupProofWords({ ...base.proof, ageDays: 4.2 }, NOW)).toBe("passed 4d ago");
  });
});
