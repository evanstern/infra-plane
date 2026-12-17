// Spec 177 T001: the miner interface's config, zod-checked with doc-page errors.
import { describe, expect, it } from "vitest";
import { parseRetroConfig, parseRetroCron } from "../src/app/retrospective/config.js";

const KNOWN = ["knowledge-gaps", "eval-cases"];

describe("parseRetroConfig", () => {
  it("defaults to no miners, Monday 06:00, 7 days, 20 proposals", () => {
    const { config, problems } = parseRetroConfig({}, KNOWN);
    expect(problems).toEqual([]);
    expect(config.miners).toEqual([]);
    expect(config.schedule).toEqual({ kind: "weekly", day: "mon", at: "06:00" });
    expect(config.windowDays).toBe(7);
    expect(config.maxProposals).toBe(20);
    expect(config.gapMinQuestions).toBe(3);
    expect(config.lessonFixWindowMin).toBe(60);
    expect(config.lessonMinRepeats).toBe(3);
    expect(config.runbookGapMin).toBe(30);
    expect(config.runbookMinLen).toBe(3);
    expect(config.runbookMinCount).toBe(3);
    expect(config.hintDenyMin).toBe(5);
    expect(config.hintApproveMin).toBe(10);
    expect(config.memoryMinRepeats).toBe(4);
    expect(config.memoryDeclineMin).toBe(3);
    expect(config.memoryRoutineMin).toBe(3);
  });

  it("reads the memory miner's three keys and names them when out of range", () => {
    const ok = parseRetroConfig(
      {
        IP_RETRO_MEMORY_MIN_REPEATS: "6",
        IP_RETRO_MEMORY_DECLINE_MIN: "4",
        IP_RETRO_MEMORY_ROUTINE_MIN: "5",
      },
      KNOWN,
    );
    expect(ok.problems).toEqual([]);
    expect(ok.config.memoryMinRepeats).toBe(6);
    expect(ok.config.memoryDeclineMin).toBe(4);
    expect(ok.config.memoryRoutineMin).toBe(5);
    const bad = parseRetroConfig(
      {
        IP_RETRO_MEMORY_MIN_REPEATS: "1",
        IP_RETRO_MEMORY_DECLINE_MIN: "x",
        IP_RETRO_MEMORY_ROUTINE_MIN: "5000",
      },
      KNOWN,
    );
    for (const k of ["MIN_REPEATS", "DECLINE_MIN", "ROUTINE_MIN"]) {
      const m = bad.problems.find((x) => x.includes(`IP_RETRO_MEMORY_${k}`));
      expect(m).toBeDefined();
      expect(m).toContain("docs/retrospective.md");
    }
  });

  it("reads the policy-hints miner's two keys and names them when out of range", () => {
    const ok = parseRetroConfig(
      { IP_RETRO_HINT_DENY_MIN: "8", IP_RETRO_HINT_APPROVE_MIN: "20" },
      KNOWN,
    );
    expect(ok.problems).toEqual([]);
    expect(ok.config.hintDenyMin).toBe(8);
    expect(ok.config.hintApproveMin).toBe(20);
    const bad = parseRetroConfig(
      { IP_RETRO_HINT_DENY_MIN: "1", IP_RETRO_HINT_APPROVE_MIN: "x" },
      KNOWN,
    );
    for (const k of ["DENY_MIN", "APPROVE_MIN"]) {
      expect(bad.problems.some((m) => m.includes(`IP_RETRO_HINT_${k}`))).toBe(true);
    }
  });

  it("reads the runbook-drafts miner's three keys and names them when out of range", () => {
    const ok = parseRetroConfig(
      {
        IP_RETRO_RUNBOOK_GAP_MIN: "10",
        IP_RETRO_RUNBOOK_MIN_LEN: "4",
        IP_RETRO_RUNBOOK_MIN_COUNT: "5",
      },
      KNOWN,
    );
    expect(ok.problems).toEqual([]);
    expect(ok.config.runbookGapMin).toBe(10);
    expect(ok.config.runbookMinLen).toBe(4);
    expect(ok.config.runbookMinCount).toBe(5);
    const bad = parseRetroConfig(
      {
        IP_RETRO_RUNBOOK_GAP_MIN: "0",
        IP_RETRO_RUNBOOK_MIN_LEN: "9",
        IP_RETRO_RUNBOOK_MIN_COUNT: "1",
      },
      KNOWN,
    );
    for (const k of ["GAP_MIN", "MIN_LEN", "MIN_COUNT"]) {
      expect(bad.problems.some((m) => m.includes(`IP_RETRO_RUNBOOK_${k}`))).toBe(true);
    }
  });

  it("reads the lessons miner's two keys and names them when they are out of range", () => {
    const ok = parseRetroConfig(
      { IP_RETRO_LESSON_FIX_WINDOW_MIN: "30", IP_RETRO_LESSON_MIN_REPEATS: "5" },
      KNOWN,
    );
    expect(ok.problems).toEqual([]);
    expect(ok.config.lessonFixWindowMin).toBe(30);
    expect(ok.config.lessonMinRepeats).toBe(5);
    const bad = parseRetroConfig(
      { IP_RETRO_LESSON_FIX_WINDOW_MIN: "0", IP_RETRO_LESSON_MIN_REPEATS: "1" },
      KNOWN,
    );
    expect(bad.problems.some((m) => m.includes("IP_RETRO_LESSON_FIX_WINDOW_MIN"))).toBe(true);
    expect(bad.problems.some((m) => m.includes("IP_RETRO_LESSON_MIN_REPEATS"))).toBe(true);
  });

  it("reads the enabled miners, trimming and de-duplicating", () => {
    const { config, problems } = parseRetroConfig(
      { IP_RETRO_MINERS: " knowledge-gaps, eval-cases ,knowledge-gaps" },
      KNOWN,
    );
    expect(problems).toEqual([]);
    expect(config.miners).toEqual(["knowledge-gaps", "eval-cases"]);
  });

  it("names the variable and the docs page for each problem", () => {
    const { problems } = parseRetroConfig(
      {
        IP_RETRO_MINERS: "nope",
        IP_RETRO_SCHEDULE: "*/5 * * * *",
        IP_RETRO_WINDOW_DAYS: "0",
        IP_RETRO_MAX_PROPOSALS: "many",
      },
      KNOWN,
    );
    expect(problems).toHaveLength(4);
    for (const p of problems) {
      expect(p).toContain("IP_RETRO_");
      expect(p).toContain("docs/retrospective.md");
    }
  });

  it("treats empty values as unset", () => {
    const { config, problems } = parseRetroConfig(
      { IP_RETRO_MINERS: "", IP_RETRO_WINDOW_DAYS: "" },
      KNOWN,
    );
    expect(problems).toEqual([]);
    expect(config.miners).toEqual([]);
    expect(config.windowDays).toBe(7);
  });
});

describe("parseRetroCron", () => {
  it("reads a weekday and a daily time", () => {
    expect(parseRetroCron("30 7 * * 0")).toEqual({ kind: "weekly", day: "sun", at: "07:30" });
    expect(parseRetroCron("0 6 * * 7")).toEqual({ kind: "weekly", day: "sun", at: "06:00" });
    expect(parseRetroCron("5 4 * * *")).toEqual({ kind: "daily", at: "04:05" });
  });
  it("refuses what the scheduler cannot run", () => {
    expect(typeof parseRetroCron("0 6 1 * *")).toBe("string");
    expect(typeof parseRetroCron("0 6 * *")).toBe("string");
    expect(typeof parseRetroCron("0 25 * * 1")).toBe("string");
  });
});
