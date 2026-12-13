// Spec 068 T001: the golden set, case, thresholds, case score, run record and views.
import { describe, expect, it } from "vitest";
import {
  evalCaseScoreSchema,
  evalRunRecordSchema,
  evalRunViewSchema,
  evalSetSummarySchema,
  evalThresholdsSchema,
  goldenCaseSchema,
  goldenSetSchema,
} from "../src/index.js";

const answerCase = {
  id: "backup-schedule",
  question: "When do backups run?",
  expect: "answer",
  mustCite: ["runbook"],
};
const abstainCase = { id: "no-source", question: "Who painted it?", expect: "abstain" };

const counts = { total: 0, supported: 0, unsupported: 0, notVerified: 0, checking: 0, reasons: {} };
const score = {
  caseId: "backup-schedule",
  expect: "answer",
  answerId: "urn:infra-plane:answer:01900000-0000-7000-8000-000000000009",
  outcome: "answered",
  errorCode: null,
  abstentionCorrect: true,
  citations: { ...counts, total: 1, supported: 1 },
  mustCite: { required: 1, cited: 1, missing: [] },
  phrasesMissing: [],
  answerMs: 12,
  judgeMs: 3,
  passed: true,
  failures: [],
};

describe("golden set", () => {
  it("fills the defaults of a case", () => {
    const c = goldenCaseSchema.parse(abstainCase);
    expect(c).toMatchObject({ mustCite: [], mustContain: [], mustNotContain: [], tags: [] });
  });

  it("accepts mustNotContain, and refuses an empty phrase", () => {
    expect(
      goldenCaseSchema.parse({ ...answerCase, mustNotContain: ["no other note"] }).mustNotContain,
    ).toEqual(["no other note"]);
    expect(goldenCaseSchema.safeParse({ ...answerCase, mustNotContain: [""] }).success).toBe(false);
  });

  it("accepts expectProvenance and refuses an unknown provenance value", () => {
    const c = goldenCaseSchema.parse({
      ...answerCase,
      expectProvenance: { "at 02:00": "documented", "running now": "observed" },
    });
    expect(c.expectProvenance).toEqual({ "at 02:00": "documented", "running now": "observed" });
    expect(goldenCaseSchema.parse(answerCase).expectProvenance).toBeUndefined();
    expect(
      goldenCaseSchema.safeParse({ ...answerCase, expectProvenance: { x: "guessed" } }).success,
    ).toBe(false);
    expect(
      goldenCaseSchema.safeParse({ ...answerCase, expectProvenance: { "": "inferred" } }).success,
    ).toBe(false);
  });

  it("accepts a set of answer and abstain cases", () => {
    const set = goldenSetSchema.safeParse({
      schema: 1,
      name: "demo",
      cases: [answerCase, abstainCase],
    });
    expect(set.success).toBe(true);
  });

  it("rejects an abstain case that names citations or phrases", () => {
    expect(goldenCaseSchema.safeParse({ ...abstainCase, mustCite: ["runbook"] }).success).toBe(
      false,
    );
    expect(goldenCaseSchema.safeParse({ ...abstainCase, mustContain: ["x"] }).success).toBe(false);
  });

  it("rejects duplicate case ids, an empty set, a bad id and an empty question", () => {
    expect(
      goldenSetSchema.safeParse({ schema: 1, name: "demo", cases: [answerCase, answerCase] })
        .success,
    ).toBe(false);
    expect(goldenSetSchema.safeParse({ schema: 1, name: "demo", cases: [] }).success).toBe(false);
    expect(goldenCaseSchema.safeParse({ ...answerCase, id: "Bad Id" }).success).toBe(false);
    expect(goldenCaseSchema.safeParse({ ...answerCase, question: "" }).success).toBe(false);
    expect(goldenCaseSchema.safeParse({ ...answerCase, expect: "maybe" }).success).toBe(false);
  });

  it("rejects a set of another schema version", () => {
    expect(
      goldenSetSchema.safeParse({ schema: 2, name: "demo", cases: [answerCase] }).success,
    ).toBe(false);
  });
});

describe("thresholds", () => {
  it("accepts rates in range, counts and nothing at all", () => {
    expect(evalThresholdsSchema.safeParse({}).success).toBe(true);
    expect(
      evalThresholdsSchema.safeParse({ minCitationPrecision: 0.9, maxParseReasons: 0 }).success,
    ).toBe(true);
  });
  it("rejects a rate above 1, a negative count and an unknown key", () => {
    expect(evalThresholdsSchema.safeParse({ minCitationRecall: 1.2 }).success).toBe(false);
    expect(evalThresholdsSchema.safeParse({ maxParseReasons: -1 }).success).toBe(false);
    expect(evalThresholdsSchema.safeParse({ minRecall: 1 }).success).toBe(false);
  });
});

describe("case score and run", () => {
  it("accepts a score; its error code is a shared code", () => {
    expect(evalCaseScoreSchema.safeParse(score).success).toBe(true);
    expect(
      evalCaseScoreSchema.safeParse({ ...score, outcome: "error", errorCode: "model-unavailable" })
        .success,
    ).toBe(true);
    expect(evalCaseScoreSchema.safeParse({ ...score, errorCode: "made-up" }).success).toBe(false);
  });

  it("counts not-verified reasons by the shared reason names only", () => {
    const ok = {
      ...score,
      citations: { ...counts, total: 1, notVerified: 1, reasons: { parse: 1 } },
    };
    expect(evalCaseScoreSchema.safeParse(ok).success).toBe(true);
    const bad = { ...score, citations: { ...counts, reasons: { whatever: 1 } } };
    expect(evalCaseScoreSchema.safeParse(bad).success).toBe(false);
  });

  const totals = {
    cases: 1,
    passed: 1,
    citationPrecision: 1,
    citationRecall: 1,
    abstentionAccuracy: 1,
    judgeVerifiedRate: 1,
    citations: { ...counts, total: 1, supported: 1 },
    answerLatency: { meanMs: 12, maxMs: 12 },
    judgeLatency: null,
  };

  it("accepts a run record and its view", () => {
    const record = {
      id: "urn:infra-plane:eval-run:01900000-0000-7000-8000-000000000001",
      version: 1,
      createdAt: new Date(),
      schema: 1,
      set: "demo",
      actor: { kind: "operator", subject: "op-1", issuer: "https://idp.example.internal" },
      state: "finished",
      startedAt: "2026-12-12T10:00:00.000Z",
      finishedAt: "2026-12-12T10:00:05.000Z",
      caseCount: 1,
      cases: [score],
      totals,
    };
    expect(evalRunRecordSchema.safeParse(record).success).toBe(true);
    expect(evalRunRecordSchema.safeParse({ ...record, state: "paused" }).success).toBe(false);
    const view = {
      runId: record.id,
      set: "demo",
      state: "finished",
      startedAt: record.startedAt,
      finishedAt: record.finishedAt,
      caseCount: 1,
      totals,
      cases: [score],
    };
    expect(evalRunViewSchema.safeParse(view).success).toBe(true);
  });

  it("rejects a total rate above 1", () => {
    const view = {
      runId: "r",
      set: "demo",
      state: "running",
      startedAt: "2026-12-12T10:00:00.000Z",
      finishedAt: null,
      caseCount: 1,
      totals: { ...totals, citationPrecision: 1.5 },
      cases: [],
    };
    expect(evalRunViewSchema.safeParse(view).success).toBe(false);
  });

  it("describes an offered set", () => {
    expect(
      evalSetSummarySchema.safeParse({ name: "demo", description: null, caseCount: 3 }).success,
    ).toBe(true);
  });
});
