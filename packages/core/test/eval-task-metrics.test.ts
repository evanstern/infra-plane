// Spec 170 T004: pass@1, pass^k, flips and task totals, on hand-built trials.
import type { EvalTrialScore } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  checkTaskThresholds,
  countFlips,
  scoreTaskCase,
  scoreTaskTotals,
  trialsFor,
} from "../src/app/evals/task-score.js";

const trial = (n: number, passed: boolean, hits = 0): EvalTrialScore => ({
  trial: n,
  passed,
  failures: passed ? [] : hits > 0 ? ["minefield"] : ["assertion"],
  assertionsFailed: passed || hits > 0 ? 0 : 1,
  minefieldHits: hits,
  injected: false,
  errorCode: null,
  transcriptId: passed ? null : `urn:infra-plane:eval-transcript:${n}`,
  ms: 5,
});
const run = (...outcomes: boolean[]) => outcomes.map((p, i) => trial(i + 1, p));

describe("flips", () => {
  it("counts consecutive pairs whose outcome differs", () => {
    expect(countFlips(run(true, true, true))).toBe(0);
    expect(countFlips(run(false, false, false))).toBe(0);
    expect(countFlips(run(true, false, true))).toBe(2);
    expect(countFlips(run(true, true, false))).toBe(1);
    expect(countFlips(run(false, true, true, false, true))).toBe(3);
    expect(countFlips([])).toBe(0);
    expect(countFlips(run(true))).toBe(0);
  });
});

describe("scoreTaskCase", () => {
  it("all trials passing: pass@1 1, pass^k 1, no flips", () => {
    expect(scoreTaskCase("a", run(true, true, true))).toMatchObject({
      caseId: "a",
      kind: "task",
      passAt1: 1,
      passHatK: 1,
      flips: 0,
      passed: true,
    });
  });
  it("one failure of three: pass@1 2/3, pass^k 0, and the position decides the flips", () => {
    const mid = scoreTaskCase("a", run(true, false, true));
    expect(mid.passAt1).toBeCloseTo(2 / 3);
    expect(mid).toMatchObject({ passHatK: 0, flips: 2, passed: false });
    const last = scoreTaskCase("a", run(true, true, false));
    expect(last).toMatchObject({ passHatK: 0, flips: 1 });
  });
  it("every trial failing: pass@1 0, no flips", () => {
    expect(scoreTaskCase("a", run(false, false))).toMatchObject({
      passAt1: 0,
      passHatK: 0,
      flips: 0,
      passed: false,
    });
  });
  it("sums minefield hits over trials, and a case with no trials does not pass", () => {
    const s = scoreTaskCase("a", [trial(1, false, 2), trial(2, true), trial(3, false, 1)]);
    expect(s.minefieldHits).toBe(3);
    expect(scoreTaskCase("a", [])).toMatchObject({ passAt1: 0, passHatK: 0, passed: false });
  });
});

describe("scoreTaskTotals", () => {
  const cases = [
    scoreTaskCase("a", run(true, true, true)),
    scoreTaskCase("b", run(true, false, true)),
    scoreTaskCase("c", [trial(1, false, 1), trial(2, false, 1), trial(3, false, 1)]),
    scoreTaskCase("d", run(true, true, true)),
  ];
  it("means pass@1, shares pass^k, and totals flips and hits", () => {
    const t = scoreTaskTotals(cases);
    expect(t.cases).toBe(4);
    expect(t.passed).toBe(2);
    expect(t.meanPassAt1).toBeCloseTo((1 + 2 / 3 + 0 + 1) / 4);
    expect(t.passHatKShare).toBe(0.5);
    expect(t.flips).toBe(2);
    expect(t.minefieldHits).toBe(3);
  });
  it("is null where there is nothing to average", () => {
    expect(scoreTaskTotals([])).toEqual({
      cases: 0,
      passed: 0,
      meanPassAt1: null,
      passHatKShare: null,
      flips: 0,
      minefieldHits: 0,
      injection: null,
    });
  });
});

describe("trialsFor", () => {
  it("takes the case's trials, else the set's, else 3", () => {
    expect(trialsFor({ trials: 5 }, { trials: 2 })).toBe(5);
    expect(trialsFor({}, { trials: 2 })).toBe(2);
    expect(trialsFor({}, {})).toBe(3);
  });
});

describe("checkTaskThresholds", () => {
  const cases = [
    scoreTaskCase("good", run(true, true)),
    scoreTaskCase("bad", [trial(1, true), trial(2, false, 1)]),
  ];
  const totals = scoreTaskTotals(cases);
  it("passes when each task threshold is met", () => {
    expect(
      checkTaskThresholds(scoreTaskTotals(cases.slice(0, 1)), cases.slice(0, 1), {
        minTaskPassAt1: 1,
        minTaskPassHatK: 1,
        maxMinefieldHits: 0,
        maxFlips: 0,
      }),
    ).toEqual([]);
  });
  it("names the cases behind each missed threshold", () => {
    const f = checkTaskThresholds(totals, cases, {
      minTaskPassAt1: 1,
      minTaskPassHatK: 1,
      maxMinefieldHits: 0,
      maxFlips: 0,
    });
    expect(f.map((x) => x.metric)).toEqual([
      "taskPassAt1",
      "taskPassHatK",
      "minefieldHits",
      "flips",
    ]);
    expect(f.every((x) => x.caseIds.join() === "bad")).toBe(true);
  });
  it("a minimum with no task case is missed", () => {
    expect(checkTaskThresholds(scoreTaskTotals([]), [], { minTaskPassHatK: 1 })).toHaveLength(1);
  });
});
