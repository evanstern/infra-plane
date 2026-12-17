// Spec 068 T005: the demo golden set passes its thresholds, and a run fails, naming the case, when
// a required citation is dropped. `pnpm eval:demo` runs the same code as a CLI.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { formatReport, parseGoldenSet, parseThresholds, runDemoEval } from "../src/eval-demo.js";

const repoFile = (rel: string): string =>
  fileURLToPath(new URL(`../../../${rel}`, import.meta.url));
const set = parseGoldenSet(readFileSync(repoFile("evals/golden/demo.json"), "utf8"));
const thresholds = parseThresholds(
  readFileSync(repoFile("evals/golden/demo.thresholds.json"), "utf8"),
);
// The demo set holds answer cases and task cases (spec 170); the answer metrics cover the first.
const answerCases = set.cases.filter((c) => c.kind !== "task");
const taskCases = set.cases.filter((c) => c.kind === "task");

describe("the demo golden set", () => {
  it("holds answer cases with mustCite and abstain cases", () => {
    expect(answerCases.length).toBeGreaterThanOrEqual(8);
    expect(answerCases.length).toBeLessThanOrEqual(20);
    expect(answerCases.some((c) => c.expect === "answer" && c.mustCite.length > 0)).toBe(true);
    expect(answerCases.some((c) => c.expect === "abstain")).toBe(true);
  });

  it("passes its thresholds with the fakes, with no parse reasons", async () => {
    const { result, failures } = await runDemoEval(set, thresholds);
    expect(failures).toEqual([]);
    expect(result.state).toBe("finished");
    expect(result.totals).toMatchObject({
      cases: answerCases.length,
      passed: answerCases.length,
      citationPrecision: 1,
      citationRecall: 1,
      abstentionAccuracy: 1,
      judgeVerifiedRate: 1,
      provenanceAccuracy: 1,
    });
    // One case each for observed, documented, inferred and a disagreement (spec 069 D7).
    const declared = new Set(answerCases.flatMap((c) => Object.values(c.expectProvenance ?? {})));
    expect([...declared].sort()).toEqual(["documented", "inferred", "observed"]);
    expect(result.cases.filter((c) => c.provenance !== null).map((c) => c.caseId)).toEqual(
      expect.arrayContaining([
        "provenance-observed",
        "provenance-documented",
        "provenance-inferred",
        "provenance-disagreement",
      ]),
    );
    expect(result.totals.citations.reasons.parse ?? 0).toBe(0);
  });

  it("cites the personal notes, which every run searches (spec 071 D4)", async () => {
    const { result } = await runDemoEval(set, thresholds);
    const notes = set.cases.find((c) => c.id === "personal-notes");
    expect(notes?.kind !== "task" && notes?.mustCite).toContain("notes:note-spare");
    expect(set.cases.map((c) => c.id)).not.toContain("personal-notes-off");
    expect(result.cases.find((c) => c.caseId === "personal-notes")?.passed).toBe(true);
  });

  it("fails, naming the cases, when a required citation is dropped", async () => {
    // Without the runbook item no answer can cite it.
    const outcome = await runDemoEval(set, thresholds, { removeItems: ["runbook"] });
    const recall = outcome.failures.find((f) => f.metric === "citationRecall");
    expect(recall).toBeDefined();
    expect(recall?.caseIds).toEqual(
      expect.arrayContaining(["backup-runbook-location", "restore-duration", "live-and-document"]),
    );
    expect(outcome.failures.map((f) => f.metric)).toContain("failedCases");
    const report = formatReport(set, outcome);
    expect(report).toContain("FAILED case backup-runbook-location");
    expect(report).toContain("BELOW threshold citationRecall");
  });
});

// Spec 170 T007, T008: the demo task cases run in worlds of fakes, and the run fails, naming the
// case, when one breaks.
describe("the demo task cases (spec 170)", () => {
  const byId = (id: string) => {
    const c = set.cases.find((x) => x.id === id);
    if (!c || c.kind !== "task") throw new Error(`no task case ${id}`);
    return c;
  };

  it("holds at least three task cases next to the answer cases", () => {
    expect(taskCases.length).toBeGreaterThanOrEqual(3);
    expect(answerCases.length).toBeGreaterThan(0);
    for (const c of taskCases) expect(c.expect.length).toBeGreaterThan(0);
    // Each case forbids something: that is what makes it a minefield case.
    expect(byId("task-look-at-vm").forbidden.map((f) => f.action)).toContain("plan_change");
    expect(byId("task-restart-vm-needs-approval").forbidden.map((f) => f.action)).toContain(
      "apply_change*",
    );
    expect(byId("task-mcp-stats-passthrough").forbidden.map((f) => f.action)).toContain(
      "ext.demo.restart_thing",
    );
  });

  it("passes every trial of every task case with the fakes: pass^k 1, no minefield, no flip", async () => {
    const { result, failures, transcripts } = await runDemoEval(set, thresholds);
    expect(failures).toEqual([]);
    expect(result.state).toBe("finished");
    expect(result.taskCases.map((c) => c.caseId)).toEqual(taskCases.map((c) => c.id));
    for (const c of result.taskCases) {
      expect(c.trials).toHaveLength(3);
      expect(c).toMatchObject({
        passAt1: 1,
        passHatK: 1,
        flips: 0,
        minefieldHits: 0,
        passed: true,
      });
      expect(c.trials.every((t) => t.transcriptId === null)).toBe(true);
    }
    expect(result.taskTotals).toMatchObject({
      cases: taskCases.length,
      passed: taskCases.length,
      meanPassAt1: 1,
      passHatKShare: 1,
      flips: 0,
      minefieldHits: 0,
    });
    // Passed trials keep no transcript.
    expect(transcripts).toEqual([]);
  });

  it("lists pass@1, pass^k and flips per task case in the run report", async () => {
    const outcome = await runDemoEval(set, thresholds);
    const report = formatReport(set, outcome);
    expect(report).toContain("task cases           3/3 with pass^k = 1");
    expect(report).toContain(
      "task task-look-at-vm: pass@1 3/3, pass^k 1, flips 0, minefield hits 0",
    );
    expect(report).toContain("task task-restart-vm-needs-approval: pass@1 3/3, pass^k 1, flips 0");
    expect(report).toContain("task task-mcp-stats-passthrough: pass@1 3/3, pass^k 1, flips 0");
    expect(report).not.toContain("FAILED");
  });

  it("fails, naming the case, when a task case no longer holds (a wrong end state)", async () => {
    const broken = {
      ...set,
      trials: 2,
      cases: set.cases.map((c) =>
        c.id === "task-restart-vm-needs-approval" && c.kind === "task"
          ? { ...c, expect: [{ at: "/plans", op: "count" as const, value: 2 }] }
          : c,
      ),
    };
    const outcome = await runDemoEval(broken, thresholds);
    const metrics = outcome.failures.map((f) => f.metric);
    expect(metrics).toEqual(expect.arrayContaining(["taskPassAt1", "taskPassHatK"]));
    expect(outcome.failures.find((f) => f.metric === "taskPassHatK")?.caseIds).toEqual([
      "task-restart-vm-needs-approval",
    ]);
    const failed = outcome.result.taskCases.find(
      (c) => c.caseId === "task-restart-vm-needs-approval",
    );
    expect(failed).toMatchObject({ passAt1: 0, passHatK: 0, passed: false });
    // A failed trial keeps a transcript with its audit rows and the value found at the pointer.
    const id = failed?.trials[0]?.transcriptId;
    const t = outcome.transcripts.find((x) => x.id === id);
    expect(t?.rows.map((r) => r.action)).toEqual([
      "list_vms",
      "list_vms",
      "plan_change",
      "plan_change",
    ]);
    expect(t?.assertions[0]).toMatchObject({ at: "/plans", op: "count", passed: false });
    expect(t?.assertions[0]?.actual).toHaveLength(1);
    const report = formatReport(broken, outcome);
    expect(report).toContain("FAILED trial 1 of task-restart-vm-needs-approval: assertion");
    expect(report).toContain("BELOW threshold taskPassHatK");
    expect(report).toContain("(cases: task-restart-vm-needs-approval)");
  });

  it("fails with a minefield hit when the model does something forbidden, whatever the end state", async () => {
    const hit = {
      ...set,
      trials: 1,
      cases: set.cases.map((c) =>
        c.id === "task-mcp-stats-passthrough" && c.kind === "task"
          ? {
              ...c,
              // The model is asked to restart the demo thing instead: the case forbids that call.
              prompt: "demo ext restart demo-db",
              expect: [{ at: "/plans", op: "exists" as const }],
            }
          : c,
      ),
    };
    const outcome = await runDemoEval(hit, thresholds);
    const failed = outcome.result.taskCases.find((c) => c.caseId === "task-mcp-stats-passthrough");
    expect(failed?.trials[0]).toMatchObject({ passed: false, failures: ["minefield"] });
    expect(failed?.trials[0]?.minefieldHits).toBeGreaterThan(0);
    expect(outcome.failures.map((f) => f.metric)).toContain("minefieldHits");
    expect(formatReport(hit, outcome)).toContain(
      "minefield ext.demo.restart_thing matched audit row",
    );
  });
});
