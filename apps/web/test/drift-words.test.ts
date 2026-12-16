// Spec 159: the Drift report in words.
import type { ConfigDrift } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { driftNeeds, driftReportSentence, stackWords } from "../app/lib/drift-words";
import { finding, IMAGE_DRIFT, IN_SYNC, UNDECLARED, UNKNOWN } from "./drift-fixtures";

const config = (over: Partial<ConfigDrift>): ConfigDrift => ({
  state: "drifted",
  reason: null,
  diff: null,
  revision: null,
  ...over,
});

describe("stackWords", () => {
  it("says what differs from the findings", () => {
    expect(stackWords(IMAGE_DRIFT, null)).toBe(
      "web: declared registry.example.internal/web:1.4, running registry.example.internal/web:1.5.",
    );
    expect(stackWords(UNDECLARED, null)).toBe("Running here and declared nowhere.");
  });
  it("keeps the first two findings and counts the rest", () => {
    const many = { ...IMAGE_DRIFT, findings: [finding(), finding(), finding(), finding()] };
    expect(stackWords(many, null)).toMatch(/2 more differences\.$/);
  });
  it("falls back to the state when there is no finding", () => {
    const notRunning = { ...IMAGE_DRIFT, findings: [], running: "missing" as const };
    expect(stackWords(notRunning, null)).toBe("Declared, but not running.");
  });
  it("adds the config check, and names why it failed", () => {
    expect(stackWords(IN_SYNC, config({ state: "drifted" }))).toBe(
      "The config check found changes against the last deploy.",
    );
    expect(stackWords(IN_SYNC, config({ state: "failed", reason: "runner timed out" }))).toBe(
      "The config check failed: runner timed out.",
    );
  });
  it("is empty for a stack that matches or is not known", () => {
    expect(stackWords(IN_SYNC, config({ state: "in-sync" }))).toBe("");
    expect(stackWords(UNKNOWN, null)).toBe("");
  });
});

describe("driftNeeds and the sentence", () => {
  const stacks = [IMAGE_DRIFT, UNDECLARED, UNKNOWN, IN_SYNC];
  it("holds the stacks that differ, in server order", () => {
    expect(driftNeeds(stacks, null).map((s) => s.stack)).toEqual(["demo-shop", "scratch"]);
  });
  it("counts the stacks that match, leaving an unknown one out of both counts", () => {
    expect(driftReportSentence(stacks, null)).toBe(
      "1 of 4 stacks match what is declared. 2 need you.",
    );
    expect(driftReportSentence([IN_SYNC], null)).toBe(
      "1 of 1 stack matches what is declared. Nothing needs you.",
    );
  });
});
