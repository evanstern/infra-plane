import { describe, expect, it } from "vitest";
import {
  type Backup,
  compareSubjectStates,
  computeSubjectState,
  type Subject,
  sizeTrendOf,
} from "../src/domain/backups.js";
import type { RestoreProof } from "../src/domain/restore-proof.js";

const now = new Date("2026-06-10T12:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const subject = (over: Partial<Subject> = {}): Subject => ({
  key: "vm:101",
  kind: "vm",
  name: "web",
  intervalHours: 24,
  graceRatio: 0.5,
  notBackedUp: null,
  origin: "inventory",
  ...over,
});

let seq = 0;
const backup = (hoursAgo: number, over: Partial<Backup> = {}): Backup => ({
  id: `b${++seq}`,
  sourceName: "hv",
  subject: "vm:101",
  at: new Date(now.getTime() - hoursAgo * HOUR),
  outcome: "ok",
  sizeBytes: 100,
  verification: { state: "verified", reason: null, checkedAt: now },
  ...over,
});

const proof = (daysAgo: number, outcome: "passed" | "failed" = "passed"): RestoreProof => ({
  id: `urn:infra-plane:restore-proof:p${++seq}`,
  version: 1,
  createdAt: new Date(now.getTime() - daysAgo * DAY),
  subject: "vm:101",
  backupSourceName: "hv",
  backupId: "b1",
  backupAt: new Date(now.getTime() - (daysAgo + 1) * DAY),
  performedAt: new Date(now.getTime() - daysAgo * DAY),
  restoredTo: "scratch",
  checks: "boots",
  outcome,
  evidence: "",
  author: { kind: "operator", actor: "op" },
});

const state = (
  backups: Backup[],
  proofs: RestoreProof[] = [],
  over: { subject?: Subject; proofMaxAgeDays?: number; stale?: boolean } = {},
) =>
  computeSubjectState({
    subject: over.subject ?? subject(),
    backups,
    proofs,
    now,
    proofMaxAgeDays: over.proofMaxAgeDays ?? 180,
    stale: over.stale ?? false,
  });

describe("flags", () => {
  it("flags no-backup (plus unproven) when the subject has no successful backup", () => {
    expect(state([]).flags).toEqual(["no-backup", "unproven"]);
  });

  it("treats a subject with only failed runs as having no backup", () => {
    const s = state([backup(1, { outcome: "failed", sizeBytes: null })]);
    expect(s.flags).toContain("no-backup");
    expect(s.newest?.outcome).toBe("failed");
  });

  it("never flags a notBackedUp service as no-backup, and leaves it clean", () => {
    const s = state([], [], {
      subject: subject({ key: "service:cache", kind: "service", notBackedUp: "rebuilt" }),
    });
    expect(s.flags).toEqual([]);
  });

  it("flags restore-failed when the newest proof failed", () => {
    expect(state([backup(1)], [proof(10), proof(2, "failed")]).flags).toEqual(["restore-failed"]);
  });

  it("does not flag restore-failed when a later proof passed", () => {
    expect(state([backup(1)], [proof(10, "failed"), proof(2)]).flags).toEqual([]);
  });

  it("flags verification-failed on the newest successful backup", () => {
    const s = state(
      [
        backup(1, {
          verification: { state: "failed", reason: "checksum mismatch", checkedAt: now },
        }),
      ],
      [proof(1)],
    );
    expect(s.flags).toEqual(["verification-failed"]);
  });

  it("does not flag unverified or pending backups", () => {
    for (const st of ["unverified", "pending"] as const) {
      const s = state(
        [backup(1, { verification: { state: st, reason: null, checkedAt: null } })],
        [proof(1)],
      );
      expect(s.flags).toEqual([]);
    }
  });

  it("flags overdue only after interval x (1 + grace)", () => {
    expect(state([backup(36)], [proof(1)]).flags).toEqual([]); // exactly 36h: not older
    expect(state([backup(36.1)], [proof(1)]).flags).toEqual(["overdue"]);
  });

  it("measures overdue from the newest successful backup, ignoring a newer failed run", () => {
    const s = state([backup(1, { outcome: "failed", sizeBytes: null }), backup(40)], [proof(1)]);
    expect(s.flags).toEqual(["overdue"]);
  });

  it("uses the subject's own interval and grace", () => {
    const sub = subject({ intervalHours: 6, graceRatio: 1 });
    expect(state([backup(13)], [proof(1)], { subject: sub }).flags).toEqual(["overdue"]);
    expect(state([backup(11)], [proof(1)], { subject: sub }).flags).toEqual([]);
  });

  it("flags size-drop when the newest is below half the median of the previous", () => {
    const bs = [backup(1, { sizeBytes: 40 }), backup(25), backup(49), backup(73)];
    expect(state(bs, [proof(1)]).flags).toEqual(["size-drop"]);
  });

  it("does not flag size-drop at exactly half the median", () => {
    const bs = [backup(1, { sizeBytes: 50 }), backup(25), backup(49), backup(73)];
    expect(state(bs, [proof(1)]).flags).toEqual([]);
  });

  it("ignores size-drop with fewer than 3 prior successful backups", () => {
    const bs = [backup(1, { sizeBytes: 1 }), backup(25), backup(49)];
    expect(state(bs, [proof(1)]).flags).toEqual([]);
  });

  it("uses the median of at most the 10 previous backups", () => {
    // 10 previous at 100, plus 5 older tiny ones that must not count.
    const prev = Array.from({ length: 10 }, (_, i) => backup(25 + i));
    const old = Array.from({ length: 5 }, (_, i) => backup(100 + i, { sizeBytes: 1 }));
    expect(state([backup(1, { sizeBytes: 60 }), ...prev, ...old], [proof(1)]).flags).toEqual([]);
    expect(state([backup(1, { sizeBytes: 49 }), ...prev, ...old], [proof(1)]).flags).toEqual([
      "size-drop",
    ]);
  });

  it("skips failed runs and null sizes when counting prior backups", () => {
    const bs = [
      backup(1, { sizeBytes: 10 }),
      backup(2, { outcome: "failed", sizeBytes: null }),
      backup(25),
      backup(49),
    ];
    expect(state(bs, [proof(1)]).flags).toEqual([]); // only 2 prior successes
  });

  it("flags unproven when there is no passed proof, and does not flag it for unverified backups", () => {
    const s = state([
      backup(1, { verification: { state: "unverified", reason: null, checkedAt: null } }),
    ]);
    expect(s.flags).toEqual(["unproven"]);
  });

  it("flags proof-stale when the newest passed proof is older than the limit", () => {
    expect(state([backup(1)], [proof(181)]).flags).toEqual(["proof-stale"]);
    expect(state([backup(1)], [proof(179)]).flags).toEqual([]);
    expect(state([backup(1)], [proof(40)], { proofMaxAgeDays: 30 }).flags).toEqual(["proof-stale"]);
  });

  it("orders flags by severity", () => {
    const bs = [
      backup(100, {
        sizeBytes: 10,
        verification: { state: "failed", reason: null, checkedAt: now },
      }),
      backup(125),
      backup(150),
      backup(175),
    ];
    const s = state(bs, [proof(300), proof(2, "failed")]);
    expect(s.flags).toEqual([
      "restore-failed",
      "verification-failed",
      "overdue",
      "size-drop",
      "proof-stale",
    ]);
  });

  it("flags nothing for an undeclared or orphaned subject except a failed verification", () => {
    const orphan = subject({ origin: "orphaned" });
    expect(state([backup(500)], [], { subject: orphan }).flags).toEqual([]);
    const bad = backup(500, { verification: { state: "failed", reason: null, checkedAt: now } });
    expect(state([bad], [], { subject: orphan }).flags).toEqual(["verification-failed"]);
    expect(state([], [], { subject: subject({ origin: "undeclared" }) }).flags).toEqual([]);
  });
});

describe("state fields", () => {
  it("sizeTrend lists up to 10 successful sizes, oldest first", () => {
    const bs = Array.from({ length: 12 }, (_, i) => backup(i * 24 + 1, { sizeBytes: 1000 - i }));
    bs.push(backup(0.5, { outcome: "failed", sizeBytes: null }));
    const trend = sizeTrendOf(bs);
    expect(trend).toHaveLength(10);
    expect(trend[0]).toBe(1000 - 9);
    expect(trend.at(-1)).toBe(1000);
  });

  it("recent is newest first, at most 20, and newest is the newest completed backup", () => {
    const bs = Array.from({ length: 25 }, (_, i) => backup(i + 1));
    const s = state(bs);
    expect(s.recent).toHaveLength(20);
    expect(s.recent[0]?.id).toBe(bs[0]?.id);
    expect(s.newest?.id).toBe(bs[0]?.id);
  });

  it("an in-progress backup appears in recent but is not newest and not a backup", () => {
    const s = state(
      [backup(0.1, { outcome: "in-progress", sizeBytes: null }), backup(2)],
      [proof(1)],
    );
    expect(s.recent[0]?.outcome).toBe("in-progress");
    expect(s.newest?.outcome).toBe("ok");
    expect(s.flags).toEqual([]);
  });

  it("summarises proofs: newest, newest passed and its age in days", () => {
    const s = state([backup(1)], [proof(10), proof(5, "failed"), proof(3)]);
    expect(s.proof.newest?.performedAt).toEqual(new Date(now.getTime() - 3 * DAY));
    expect(s.proof.newestPassed?.performedAt).toEqual(new Date(now.getTime() - 3 * DAY));
    expect(s.proof.ageDays).toBe(3);
    const none = state([backup(1)]);
    expect(none.proof).toEqual({ newest: null, newestPassed: null, ageDays: null });
  });

  it("passes stale through", () => {
    expect(state([backup(1)], [], { stale: true }).stale).toBe(true);
  });
});

describe("ordering", () => {
  it("sorts flagged subjects first, most severe first, then by key", () => {
    const mk = (
      key: Subject["key"],
      flagged: Parameters<typeof state>[0],
      proofs: RestoreProof[] = [],
    ) => state(flagged, proofs, { subject: subject({ key, name: key }) });
    const clean = mk("vm:1", [backup(1)], [proof(1)]);
    const overdue = mk("vm:2", [backup(100)], [proof(1)]);
    const none = mk("vm:3", []);
    const unproven = mk("vm:4", [backup(1)]);
    const sorted = [clean, unproven, overdue, none]
      .sort(compareSubjectStates)
      .map((s) => s.subject.key);
    expect(sorted).toEqual(["vm:3", "vm:2", "vm:4", "vm:1"]);
  });
});

describe("unscheduled flag (spec 109)", () => {
  const withInput = (
    over: { subject?: Subject; unscheduled?: boolean },
    backups: Backup[] = [backup(1)],
  ) =>
    computeSubjectState({
      subject: over.subject ?? subject(),
      backups,
      proofs: [proof(1)],
      now,
      proofMaxAgeDays: 180,
      stale: false,
      ...(over.unscheduled === undefined ? {} : { unscheduled: over.unscheduled }),
    });

  it("flags a VM subject whose schedules are known and uncovered", () => {
    expect(withInput({ unscheduled: true }).flags).toEqual(["unscheduled"]);
  });
  it("does not flag when absent or false", () => {
    expect(withInput({}).flags).toEqual([]);
    expect(withInput({ unscheduled: false }).flags).toEqual([]);
  });
  it("never flags a service or an orphaned VM", () => {
    const svc = subject({ key: "service:db", kind: "service", name: "db" });
    expect(withInput({ subject: svc, unscheduled: true }).flags).toEqual([]);
    expect(
      withInput({ subject: subject({ origin: "orphaned" }), unscheduled: true }).flags,
    ).toEqual([]);
  });
  it("sorts between overdue and size-drop", () => {
    const s = withInput({ unscheduled: true }, []);
    expect(s.flags).toEqual(["no-backup", "unscheduled"]);
  });
});
