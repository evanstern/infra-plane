import { describe, expect, it } from "vitest";
import {
  applyRefusal,
  effectiveStatus,
  isFinal,
  isLive,
  newStep,
  outcomeOf,
  type PlanRecord,
  type PlanStatus,
  type PlanStep,
  type StepStatus,
} from "../src/domain/plan.js";

const T0 = Date.parse("2026-01-01T00:00:00.000Z");
const expiresAt = new Date(T0 + 60_000).toISOString();
const planWith = (status: PlanStatus) => ({ status, expiresAt }) as unknown as PlanRecord;
const steps = (...statuses: StepStatus[]): PlanStep[] =>
  statuses.map((status, i) => ({ ...newStep(i, "vm.start", {}), status }));

const ALL: PlanStatus[] = [
  "pending",
  "approved",
  "rejected",
  "expired",
  "invalid",
  "applying",
  "applied",
];

describe("effectiveStatus", () => {
  it("expires live plans at and after expiresAt, not before", () => {
    for (const s of ["pending", "approved"] as const) {
      expect(effectiveStatus(planWith(s), new Date(T0 + 59_999))).toBe(s);
      expect(effectiveStatus(planWith(s), new Date(T0 + 60_000))).toBe("expired");
      expect(effectiveStatus(planWith(s), new Date(T0 + 3_600_000))).toBe("expired");
    }
  });

  it("never expires applying or final plans", () => {
    const late = new Date(T0 + 3_600_000);
    for (const s of ["applying", "applied", "rejected", "invalid", "expired"] as const) {
      expect(effectiveStatus(planWith(s), late)).toBe(s);
    }
  });
});

describe("applyRefusal", () => {
  const expected: Record<PlanStatus, string | null> = {
    approved: null,
    pending: "not-approved",
    rejected: "rejected",
    expired: "expired",
    invalid: "invalid",
    applying: "already-claimed",
    applied: "already-applied",
  };
  it.each(ALL)("%s", (status) => {
    const r = applyRefusal(status);
    expect(r === null ? null : r.code).toBe(expected[status]);
  });
});

describe("isLive / isFinal", () => {
  it("classifies every status", () => {
    const live = ALL.filter(isLive);
    const final = ALL.filter(isFinal);
    expect(live).toEqual(["pending", "approved"]);
    expect(final).toEqual(["rejected", "expired", "invalid", "applied"]);
    expect(isLive("applying")).toBe(false);
    expect(isFinal("applying")).toBe(false);
  });
});

describe("outcomeOf", () => {
  it("failed or skipped step → failed", () => {
    expect(outcomeOf(steps("succeeded", "failed"))).toBe("failed");
    expect(outcomeOf(steps("succeeded", "skipped"))).toBe("failed");
    expect(outcomeOf(steps("unknown", "skipped"))).toBe("failed");
    expect(outcomeOf(steps("failed", "unknown"))).toBe("failed");
  });
  it("all succeeded → succeeded", () => {
    expect(outcomeOf(steps("succeeded"))).toBe("succeeded");
    expect(outcomeOf(steps("succeeded", "succeeded"))).toBe("succeeded");
  });
  it("otherwise unknown", () => {
    expect(outcomeOf(steps("unknown"))).toBe("unknown");
    expect(outcomeOf(steps("succeeded", "unknown"))).toBe("unknown");
    expect(outcomeOf(steps("running"))).toBe("unknown");
    expect(outcomeOf(steps("pending"))).toBe("unknown");
  });
});
