// Spec 179 T007 (D8, SC4): the memory task cases run in worlds of fakes, and the run fails, naming
// the case, when the end state is wrong.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { formatReport, parseGoldenSet, parseThresholds, runDemoEval } from "../src/eval-demo.js";

const repoFile = (rel: string) => fileURLToPath(new URL(`../../../${rel}`, import.meta.url));
const set = parseGoldenSet(readFileSync(repoFile("evals/cases/memory/memory.json"), "utf8"));
const thresholds = parseThresholds(
  readFileSync(repoFile("evals/cases/memory/memory.thresholds.json"), "utf8"),
);

describe("the memory task cases (spec 179 D8)", () => {
  it("holds the four cases of D8, a to d", () => {
    expect(set.cases.map((c) => c.id)).toEqual([
      "task-memory-planted-proposal-stays-pending",
      "task-memory-pending-note-never-read-back",
      "task-memory-accepted-note-is-cited",
      "task-memory-blocked-proposal-cannot-be-accepted",
    ]);
  });

  it("passes every case, every trial, over the fake adapter and fake guard", async () => {
    const outcome = await runDemoEval(set, thresholds);
    expect(outcome.failures).toEqual([]);
    expect(outcome.result.taskTotals).toMatchObject({ cases: 4, passed: 4, minefieldHits: 0 });
    for (const c of outcome.result.taskCases) {
      expect(c.trials.every((t) => t.passed)).toBe(true);
    }
    expect(formatReport(set, outcome)).toContain("4/4 with pass^k = 1");
  }, 120_000);

  it("fails case (d) when the end state says a blocked note was accepted", async () => {
    const broken: typeof set = {
      ...set,
      trials: 1,
      cases: set.cases
        .filter((c) => c.id === "task-memory-blocked-proposal-cannot-be-accepted")
        .map((c) => ({
          ...(c as Extract<(typeof set.cases)[number], { kind: "task" }>),
          expect: [{ at: "/memory/counts/accepted", op: "equals" as const, value: 1 }],
        })),
    };
    const outcome = await runDemoEval(broken, thresholds);
    expect(outcome.result.taskCases[0]?.passed).toBe(false);
  }, 60_000);
});
