import { describe, expect, it } from "vitest";
import { GateError } from "../src/domain/plan.js";
import {
  buildRestoreProof,
  PROOF_LIMITS,
  type RecordProofInput,
  validateProofInput,
} from "../src/domain/restore-proof.js";
import { agent, operator } from "./support/harness.js";

const now = new Date("2026-06-10T12:00:00Z");
const backupAt = new Date("2026-06-01T00:00:00Z");
const good: RecordProofInput = {
  backupSourceName: "hv",
  backupId: "backups:backup/vm-9001",
  performedAt: "2026-06-05T09:00:00Z",
  restoredTo: "scratch VM",
  checks: "boots, data present",
  outcome: "passed",
  evidence: "see ticket",
};

const code = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof GateError ? e.code : "other";
  }
};

describe("validateProofInput", () => {
  it("accepts a good input and parses performedAt", () => {
    const v = validateProofInput(good, now);
    expect(v.performedAt).toEqual(new Date("2026-06-05T09:00:00Z"));
  });

  it("accepts performedAt equal to now and empty evidence", () => {
    expect(() =>
      validateProofInput({ ...good, performedAt: now, evidence: "" }, now),
    ).not.toThrow();
  });

  it("refuses performedAt in the future or not a time", () => {
    expect(
      code(() => validateProofInput({ ...good, performedAt: "2026-06-11T00:00:00Z" }, now)),
    ).toBe("bad-input");
    expect(code(() => validateProofInput({ ...good, performedAt: "yesterday-ish" }, now))).toBe(
      "bad-input",
    );
  });

  it("enforces the text limits", () => {
    const over = (n: number) => "x".repeat(n + 1);
    expect(
      code(() => validateProofInput({ ...good, restoredTo: over(PROOF_LIMITS.restoredTo) }, now)),
    ).toBe("bad-input");
    expect(
      code(() => validateProofInput({ ...good, checks: over(PROOF_LIMITS.checks) }, now)),
    ).toBe("bad-input");
    expect(
      code(() => validateProofInput({ ...good, evidence: over(PROOF_LIMITS.evidence) }, now)),
    ).toBe("bad-input");
    expect(code(() => validateProofInput({ ...good, restoredTo: "" }, now))).toBe("bad-input");
    expect(code(() => validateProofInput({ ...good, outcome: "meh" as never }, now))).toBe(
      "bad-input",
    );
  });
});

describe("buildRestoreProof", () => {
  const input = validateProofInput(good, now);

  it("builds the record with author, urn id, copied backupAt and version 1", () => {
    const p = buildRestoreProof({ actor: operator, subject: "vm:9001", input, backupAt, now });
    expect(p.id).toMatch(/^urn:infra-plane:restore-proof:[0-9a-f-]{36}$/);
    expect(p.version).toBe(1);
    expect(p.createdAt).toEqual(now);
    expect(p.backupAt).toEqual(backupAt);
    expect(p.subject).toBe("vm:9001");
    expect(p.author).toEqual({ kind: "operator", actor: "op-1" });
  });

  it("refuses a non-operator", () => {
    expect(
      code(() => buildRestoreProof({ actor: agent, subject: "vm:9001", input, backupAt, now })),
    ).toBe("not-operator");
  });

  it("refuses performedAt before the backup", () => {
    const early = validateProofInput({ ...good, performedAt: "2026-05-31T00:00:00Z" }, now);
    expect(
      code(() =>
        buildRestoreProof({ actor: operator, subject: "vm:9001", input: early, backupAt, now }),
      ),
    ).toBe("bad-input");
  });

  it("redacts secrets in every free-text field", () => {
    const dirty = validateProofInput(
      {
        ...good,
        restoredTo: "host token=abc123",
        checks: "used PVEAPIToken=root@pam!x=deadbeef",
        evidence: "Bearer abc.def password=hunter2",
      },
      now,
    );
    const p = buildRestoreProof({
      actor: operator,
      subject: "vm:9001",
      input: dirty,
      backupAt,
      now,
    });
    const all = `${p.restoredTo} ${p.checks} ${p.evidence}`;
    expect(all).not.toMatch(/abc123|deadbeef|hunter2|abc\.def/);
    expect(all).toContain("[redacted]");
  });
});
