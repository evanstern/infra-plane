// Spec 159: the Health report in words: the sentence, what each check says, and Needs you.
import { describe, expect, it } from "vitest";
import { checkRowHref, checkWords, healthNeeds, healthSentence } from "../app/lib/health-words";
import {
  check,
  DISK,
  DOWN,
  FLAPPING,
  finding,
  ORPHAN,
  report,
  SILENT,
  UP_VM,
} from "./health-fixtures";

const NOW = Date.parse("2026-12-11T12:00:00Z");

describe("checkWords", () => {
  it("says how long a check has been down, with its last message", () => {
    expect(checkWords(DOWN, NOW)).toBe("Down for 30m. connection refused.");
  });
  it("says flapping, silent and up in words", () => {
    expect(checkWords(FLAPPING, NOW)).toBe("Going up and down for 1h 0m.");
    expect(checkWords(SILENT, NOW)).toBe("No result for 45m.");
    expect(checkWords(UP_VM, NOW)).toBe("Up for 2h 0m.");
  });
  it("says so when a check has no result yet", () => {
    expect(checkWords(check({ state: "silent", since: null, last: null }), NOW)).toBe(
      "No result yet.",
    );
  });
});

describe("healthNeeds", () => {
  it("lists checks that are not up, worst first, then findings with no check to join", () => {
    const needs = healthNeeds(report(), NOW);
    expect(needs.map((n) => n.key)).toEqual([DOWN.id, FLAPPING.id, SILENT.id, DISK.id]);
  });
  it("adds a finding about a check to that check's row instead of counting it twice", () => {
    const needs = healthNeeds(report(), NOW);
    const silent = needs.find((n) => n.key === SILENT.id);
    expect(silent?.why).toBe("No result for 45m. Never runs: No result since 11:15.");
  });
  it("names a finding that has no check in words, critical first", () => {
    const needs = healthNeeds(report({ checks: [UP_VM], findings: [finding(), DISK] }), NOW);
    expect(needs.map((n) => n.why)).toEqual([
      "Disk pressure: Disk use is 91% on demo-web.",
      "Never runs: No result since 11:15.",
    ]);
  });
  it("is empty when every check is up and no finding stands", () => {
    expect(healthNeeds(report({ checks: [UP_VM, ORPHAN], findings: [] }), NOW)).toEqual([]);
  });
});

describe("healthSentence", () => {
  it("counts the checks that are up and the rows that need the operator", () => {
    expect(healthSentence(report(), 4)).toBe("2 of 5 checks are up. 4 need you.");
  });
  it("says there are no checks when none is set up", () => {
    expect(healthSentence(report({ checks: [], findings: [] }), 0)).toBe("No checks yet.");
  });
});

describe("checkRowHref", () => {
  it("opens the entity's Health tab where it has one, else its page, else nothing", () => {
    expect(checkRowHref("vm:9001")).toBe("/estate/vms/9001/health");
    expect(checkRowHref("device:abc")).toMatch(/^\/estate\//);
    expect(checkRowHref("host:docker-example-02")).toBeNull();
    expect(checkRowHref(null)).toBeNull();
  });
});
