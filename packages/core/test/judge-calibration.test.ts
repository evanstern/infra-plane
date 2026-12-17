// Spec 176 T001: the built-in calibration set is a validated file with at least 40 cases per label,
// plain synthetic wording, and no site data.
import { readFileSync } from "node:fs";
import { judgeCalibrationSetSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { parseJudgeCalibration } from "../src/index.js";
import { JUDGE_CALIBRATION_FILE, loadJudgeCases } from "./support/judge-cases.js";

const raw = (): unknown => JSON.parse(readFileSync(JUDGE_CALIBRATION_FILE, "utf8"));

describe("evals/judge/calibration.json", () => {
  it("validates against the schema", () => {
    expect(judgeCalibrationSetSchema.safeParse(raw()).success).toBe(true);
  });

  it("holds at least 40 supported and 40 unsupported cases with unique ids", () => {
    const cases = loadJudgeCases();
    expect(cases.filter((c) => c.verdict === "supported").length).toBeGreaterThanOrEqual(40);
    expect(cases.filter((c) => c.verdict === "unsupported").length).toBeGreaterThanOrEqual(40);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });

  it("holds no site data: no address, no real host, no credential", () => {
    const text = readFileSync(JUDGE_CALIBRATION_FILE, "utf8");
    expect(text).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    expect(text).not.toMatch(/@|https?:\/\//);
    for (const host of text.match(/\b[a-z0-9-]+(\.[a-z0-9-]+)+\b/g) ?? []) {
      expect(host).toMatch(/^example\.internal$|^demo-[a-z0-9-]+$|^\d+\.\d+$/);
    }
  });

  it("every unsupported case shares its excerpt with, or differs from, a supported one", () => {
    // Near-misses: most unsupported claims sit next to a supported claim on the same excerpt.
    const cases = loadJudgeCases();
    const supportedExcerpts = new Set(
      cases.filter((c) => c.verdict === "supported").map((c) => c.excerpt),
    );
    const near = cases.filter(
      (c) => c.verdict === "unsupported" && supportedExcerpts.has(c.excerpt),
    );
    expect(near.length).toBeGreaterThanOrEqual(40);
  });
});

describe("parseJudgeCalibration", () => {
  const mk = (n: number, verdict: "supported" | "unsupported") =>
    Array.from({ length: n }, (_, i) => ({
      id: `${verdict}-${i}`,
      claim: "c",
      excerpt: "e",
      verdict,
    }));

  it("refuses a set short of 40 cases of either label", () => {
    expect(() =>
      parseJudgeCalibration({
        schema: 1,
        cases: [...mk(40, "supported"), ...mk(39, "unsupported")],
      }),
    ).toThrow(/39 unsupported/);
  });

  it("refuses a malformed file with a readable error", () => {
    expect(() => parseJudgeCalibration({ schema: 2, cases: [] })).toThrow(
      /judge calibration set is not valid/,
    );
  });

  it("refuses a duplicate id", () => {
    const cases = [...mk(40, "supported"), ...mk(40, "unsupported")];
    cases.push({ ...cases[0], verdict: "supported" } as (typeof cases)[number]);
    expect(() => parseJudgeCalibration({ schema: 1, cases })).toThrow(/duplicate case id/);
  });
});
