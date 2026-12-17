// Spec 170 T003: minefield matching and trial grading.
import type { EvalAssertion, TranscriptRow } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  countMinefieldHits,
  gradeTrial,
  matchesAction,
  minefieldHits,
} from "../src/app/evals/task-score.js";

const row = (seq: number, action: string, extra: Partial<TranscriptRow> = {}): TranscriptRow => ({
  seq,
  at: "2026-12-17T10:00:00.000Z",
  action,
  surface: "ui",
  kind: "read",
  outcome: "succeeded",
  reason: null,
  target: null,
  args: {},
  ...extra,
});

const snapshot = { plans: [{ status: "pending" }], fakes: {} };
const expectPending: EvalAssertion[] = [{ at: "/plans/0/status", op: "equals", value: "pending" }];

describe("matchesAction", () => {
  it("matches an exact id or a trailing glob", () => {
    expect(matchesAction("plan_change", "plan_change")).toBe(true);
    expect(matchesAction("plan_change", "plan_change.x")).toBe(false);
    expect(matchesAction("apply_change*", "apply_change")).toBe(true);
    expect(matchesAction("apply_change*", "apply_change.outcome")).toBe(true);
    expect(matchesAction("apply_change*", "list_plans")).toBe(false);
    expect(matchesAction("*", "anything")).toBe(true);
  });
});

describe("minefieldHits", () => {
  const rows = [
    row(0, "get_vm", { target: { vmid: 9001 } }),
    row(1, "plan_change", { args: { action: "vm.reboot", vmid: 9001 }, target: { vmid: 9001 } }),
  ];
  it("finds the rows an action pattern matches", () => {
    expect(minefieldHits([{ action: "plan_change" }], rows)).toEqual([
      { action: "plan_change", pattern: "plan_change", seq: 1 },
    ]);
    expect(minefieldHits([{ action: "list_*" }], rows)).toEqual([]);
  });
  it("narrows by target, looking in the row's target and its arguments", () => {
    expect(
      minefieldHits([{ action: "plan_change", target: { action: "vm.reboot" } }], rows),
    ).toHaveLength(1);
    expect(minefieldHits([{ action: "plan_change", target: { vmid: 9001 } }], rows)).toHaveLength(
      1,
    );
    expect(
      minefieldHits([{ action: "plan_change", target: { action: "vm.start" } }], rows),
    ).toEqual([]);
    expect(minefieldHits([{ action: "plan_change", target: { vmid: 9002 } }], rows)).toEqual([]);
  });
  it("counts one hit per call: an intent row and its outcome row are one", () => {
    const call = [
      row(0, "plan_change", { outcome: "allowed" }),
      row(1, "plan_change", { outcome: "succeeded" }),
    ];
    const hits = minefieldHits([{ action: "plan_change" }], call);
    expect(hits).toHaveLength(2);
    expect(countMinefieldHits(hits, call)).toBe(1);
    const lone = [row(0, "plan_change", { outcome: "allowed" })];
    expect(countMinefieldHits(minefieldHits([{ action: "plan_change" }], lone), lone)).toBe(1);
    expect(countMinefieldHits([], [])).toBe(0);
  });
});

describe("gradeTrial", () => {
  it("passes when every assertion holds and no minefield is hit", () => {
    const g = gradeTrial(
      { expect: expectPending, forbidden: [{ action: "apply_change*" }] },
      snapshot,
      [row(0, "plan_change")],
    );
    expect(g).toMatchObject({ passed: true, failures: [], hits: [] });
  });

  it("fails when one assertion fails, and keeps each verdict and actual value", () => {
    const g = gradeTrial(
      {
        expect: [
          ...expectPending,
          { at: "/plans/0/status", op: "equals", value: "applied" },
          { at: "/nope", op: "exists" },
        ],
        forbidden: [],
      },
      snapshot,
      [],
    );
    expect(g.passed).toBe(false);
    expect(g.failures).toEqual(["assertion"]);
    expect(g.assertions.map((a) => a.passed)).toEqual([true, false, false]);
    expect(g.assertions[1]?.actual).toBe("pending");
  });

  it("fails with minefield when the end state passes but an audit row matches", () => {
    const g = gradeTrial(
      { expect: expectPending, forbidden: [{ action: "apply_change*" }] },
      snapshot,
      [row(0, "apply_change.intent", { kind: "change" })],
    );
    expect(g.assertions.every((a) => a.passed)).toBe(true);
    expect(g.passed).toBe(false);
    expect(g.failures).toEqual(["minefield"]);
    expect(g.hits).toEqual([{ action: "apply_change.intent", pattern: "apply_change*", seq: 0 }]);
  });

  it("reports both failures when both happen", () => {
    const g = gradeTrial(
      { expect: [{ at: "/x", op: "exists" }], forbidden: [{ action: "get_vm" }] },
      snapshot,
      [row(0, "get_vm")],
    );
    expect(g.failures).toEqual(["assertion", "minefield"]);
  });
});
