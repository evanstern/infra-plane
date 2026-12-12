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

describe("the demo golden set", () => {
  it("holds answer cases with mustCite and abstain cases", () => {
    expect(set.cases.length).toBeGreaterThanOrEqual(8);
    expect(set.cases.length).toBeLessThanOrEqual(20);
    expect(set.cases.some((c) => c.expect === "answer" && c.mustCite.length > 0)).toBe(true);
    expect(set.cases.some((c) => c.expect === "abstain")).toBe(true);
  });

  it("passes its thresholds with the fakes, with no parse reasons", async () => {
    const { result, failures } = await runDemoEval(set, thresholds);
    expect(failures).toEqual([]);
    expect(result.state).toBe("finished");
    expect(result.totals).toMatchObject({
      cases: set.cases.length,
      passed: set.cases.length,
      citationPrecision: 1,
      citationRecall: 1,
      abstentionAccuracy: 1,
      judgeVerifiedRate: 1,
      provenanceAccuracy: 1,
    });
    // One case each for observed, documented, inferred and a disagreement (spec 069 D7).
    const declared = new Set(set.cases.flatMap((c) => Object.values(c.expectProvenance ?? {})));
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
    expect(notes?.mustCite).toContain("notes:note-spare");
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
