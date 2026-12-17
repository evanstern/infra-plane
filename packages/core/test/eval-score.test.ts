// Spec 068 T002: each of the five metrics on hand-built answer records, and micro-averaged totals.
import type {
  GoldenAnswerCase,
  Level3Reason,
  Level3Verdict,
  Provenance,
} from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { checkThresholds, scoreCase, scoreTotals } from "../src/app/evals/score.js";
import { ANSWER_SCHEMA_VERSION, type AnswerRecord } from "../src/domain/answer.js";
import { operator } from "./support/qa-harness.js";

interface Cite {
  readonly handle: string;
  readonly item: string;
  readonly level3: Exclude<Level3Verdict, never>;
  readonly reason?: Level3Reason;
  readonly source?: string;
}

/** One sentence per citation, so the verdicts line up with the handles. */
const answer = (cites: readonly Cite[], over: Partial<AnswerRecord> = {}): AnswerRecord => ({
  id: "urn:infra-plane:answer:01900000-0000-7000-8000-000000000001",
  version: 3,
  createdAt: new Date(),
  schema: ANSWER_SCHEMA_VERSION,
  conversationId: "urn:infra-plane:conversation:01900000-0000-7000-8000-000000000001",
  turn: 1,
  actorKey: "k",
  actor: operator,
  question: "q",
  state: "answered",
  sources: { routed: ["docs"], timedOut: [], failed: [] },
  handles: cites.map((c) => ({
    handle: c.handle,
    source: c.source ?? "docs",
    itemId: c.item,
    ref: { locator: c.item, version: "v1", url: null },
    updatedAt: "2026-01-01T00:00:00.000Z",
    kind: "document" as const,
    title: c.item,
    chunkText: "chunk",
    carried: false,
  })),
  sentences: cites.map((c, i) => ({
    index: i,
    text: `Statement ${i} about the nightly job [${c.handle}].`,
    uncited: false,
    droppedMarkers: 0,
    heading: false,
    provenance: null,
    citations: [
      {
        handle: c.handle,
        level1: "pass" as const,
        level2: "n/a" as const,
        level3: c.level3,
        level3Reason: c.reason ?? null,
      },
    ],
  })),
  retracted: false,
  abstainReason: null,
  level3: "finished",
  finishedAt: "2026-01-01T00:00:01.000Z",
  cutOff: false,
  budgetSkipped: [],
  ...over,
});

const abstained = (): AnswerRecord =>
  answer([], { state: "abstained", abstainReason: "no-hits", retracted: false });

const answerCase = (over: Partial<GoldenAnswerCase> = {}): GoldenAnswerCase => ({
  id: "c1",
  question: "q",
  expect: "answer",
  mustCite: [],
  mustContain: [],
  mustNotContain: [],
  tags: [],
  ...over,
});
const abstainCase = (over: Partial<GoldenAnswerCase> = {}): GoldenAnswerCase =>
  answerCase({ id: "a1", expect: "abstain", ...over });

describe("citation counts and precision", () => {
  it("counts each verdict, and the not-verified reasons", () => {
    const s = scoreCase(
      answerCase(),
      answer([
        { handle: "S1", item: "a", level3: "supported" },
        { handle: "S2", item: "b", level3: "unsupported" },
        { handle: "S3", item: "c", level3: "not-verified", reason: "parse" },
        { handle: "S4", item: "d", level3: "not-verified", reason: "deadline" },
        { handle: "S5", item: "e", level3: "supported" },
      ]),
    );
    expect(s.citations).toEqual({
      total: 5,
      supported: 2,
      unsupported: 1,
      notVerified: 2,
      checking: 0,
      reasons: { parse: 1, deadline: 1 },
    });
    // Precision is supported over judged: 2 of 3.
    expect(scoreTotals([s]).citationPrecision).toBeCloseTo(2 / 3);
  });

  it("is null when nothing was judged", () => {
    const s = scoreCase(
      answerCase(),
      answer([{ handle: "S1", item: "a", level3: "not-verified", reason: "parse" }]),
    );
    expect(scoreTotals([s]).citationPrecision).toBeNull();
  });

  it("ignores heading sentences and counts nothing for a retracted answer", () => {
    const a = answer([{ handle: "S1", item: "a", level3: "supported" }]);
    const withHeading = { ...a, sentences: a.sentences.map((s) => ({ ...s, heading: true })) };
    expect(scoreCase(answerCase(), withHeading).citations.total).toBe(0);
    const retracted = answer([{ handle: "S1", item: "a", level3: "supported" }], {
      retracted: true,
      state: "abstained",
      abstainReason: "no-support",
    });
    expect(scoreCase(abstainCase(), retracted).citations.total).toBe(0);
  });
});

describe("citation recall", () => {
  it("counts the mustCite items cited, by item id or source:item", () => {
    const rec = answer([
      { handle: "S1", item: "runbook", level3: "supported" },
      { handle: "S2", item: "restart", level3: "supported", source: "wiki" },
    ]);
    const s = scoreCase(answerCase({ mustCite: ["runbook", "wiki:restart", "network"] }), rec);
    expect(s.mustCite).toEqual({ required: 3, cited: 2, missing: ["network"] });
    expect(s.failures).toContain("missing-citation");
    expect(s.passed).toBe(false);
    expect(scoreTotals([s]).citationRecall).toBeCloseTo(2 / 3);
  });

  it("does not match a bare item id against another source's qualified entry", () => {
    const rec = answer([{ handle: "S1", item: "runbook", level3: "supported" }]);
    const s = scoreCase(answerCase({ mustCite: ["wiki:runbook"] }), rec);
    expect(s.mustCite.cited).toBe(0);
  });

  it("is null with no requirement", () => {
    const s = scoreCase(answerCase(), answer([{ handle: "S1", item: "a", level3: "supported" }]));
    expect(scoreTotals([s]).citationRecall).toBeNull();
    expect(s.passed).toBe(true);
  });
});

describe("abstention accuracy", () => {
  it("is correct when the answer matches the expectation", () => {
    const yes = scoreCase(answerCase(), answer([{ handle: "S1", item: "a", level3: "supported" }]));
    const no = scoreCase(abstainCase(), abstained());
    expect([yes.abstentionCorrect, no.abstentionCorrect]).toEqual([true, true]);
    expect(no.outcome).toBe("abstained");
    expect(no.passed).toBe(true);
    expect(scoreTotals([yes, no]).abstentionAccuracy).toBe(1);
  });

  it("fails an answer that should have abstained, and an abstention that should have answered", () => {
    const answeredAnyway = scoreCase(
      abstainCase(),
      answer([{ handle: "S1", item: "a", level3: "supported" }]),
    );
    const abstainedAnyway = scoreCase(answerCase({ mustCite: ["a"] }), abstained());
    expect(answeredAnyway).toMatchObject({ abstentionCorrect: false, passed: false });
    expect(answeredAnyway.failures).toEqual(["wrong-abstention"]);
    expect(abstainedAnyway.failures).toEqual(["wrong-abstention", "missing-citation"]);
    expect(scoreTotals([answeredAnyway, abstainedAnyway]).abstentionAccuracy).toBe(0);
  });

  it("treats a retracted answer as an abstention", () => {
    const rec = answer([{ handle: "S1", item: "a", level3: "supported" }], {
      retracted: true,
      state: "abstained",
      abstainReason: "no-support",
    });
    expect(scoreCase(abstainCase(), rec).abstentionCorrect).toBe(true);
  });

  it("scores a model-unavailable or failed turn as an error with a shared code", () => {
    const down = scoreCase(
      answerCase(),
      answer([], { state: "model-unavailable", abstainReason: null }),
    );
    expect(down).toMatchObject({ outcome: "error", errorCode: "model-unavailable", passed: false });
    const failed = scoreCase(answerCase(), answer([], { state: "failed" }));
    expect(failed.errorCode).toBe("internal");
    const none = scoreCase(answerCase(), null, {
      failure: { failure: "timeout", code: "unreachable" },
    });
    expect(none).toMatchObject({
      outcome: "error",
      errorCode: "unreachable",
      failures: ["timeout"],
    });
  });
});

describe("judge-verified rate", () => {
  it("is judged citations over all citations", () => {
    const s = scoreCase(
      answerCase(),
      answer([
        { handle: "S1", item: "a", level3: "supported" },
        { handle: "S2", item: "b", level3: "unsupported" },
        { handle: "S3", item: "c", level3: "not-verified", reason: "parse" },
        { handle: "S4", item: "d", level3: "not-verified", reason: "parse" },
      ]),
    );
    const t = scoreTotals([s]);
    expect(t.judgeVerifiedRate).toBe(0.5);
    expect(t.citations.reasons).toEqual({ parse: 2 });
  });

  it("is null with no citations, and flags a judge that never settled", () => {
    expect(scoreTotals([scoreCase(abstainCase(), abstained())]).judgeVerifiedRate).toBeNull();
    const open = scoreCase(answerCase(), answer([{ handle: "S1", item: "a", level3: "checking" }]));
    expect(open.failures).toEqual(["judge-unsettled"]);
  });

  it("fails a case with an unsupported citation", () => {
    const s = scoreCase(answerCase(), answer([{ handle: "S1", item: "a", level3: "unsupported" }]));
    expect(s.failures).toEqual(["unsupported-citation"]);
  });
});

describe("latency", () => {
  it("keeps each case's times and gives mean and max over the cases that have them", () => {
    const rec = answer([{ handle: "S1", item: "a", level3: "supported" }]);
    const a = scoreCase(answerCase({ id: "x" }), rec, { answerMs: 10, judgeMs: 4 });
    const b = scoreCase(answerCase({ id: "y" }), rec, { answerMs: 31, judgeMs: 8 });
    const c = scoreCase(answerCase({ id: "z" }), rec);
    expect(a).toMatchObject({ answerMs: 10, judgeMs: 4 });
    expect(c).toMatchObject({ answerMs: null, judgeMs: null });
    const t = scoreTotals([a, b, c]);
    expect(t.answerLatency).toEqual({ meanMs: 21, maxMs: 31 });
    expect(t.judgeLatency).toEqual({ meanMs: 6, maxMs: 8 });
    expect(scoreTotals([c]).answerLatency).toBeNull();
  });
});

describe("forbidden phrases", () => {
  it("fails an answer holding a mustNotContain phrase, ignoring case, and names it", () => {
    const rec = answer([{ handle: "S1", item: "a", level3: "supported" }]);
    const s = scoreCase(answerCase({ mustNotContain: ["NIGHTLY", "no other note"] }), rec);
    expect(s.phrasesForbidden).toEqual(["NIGHTLY"]);
    expect(s.failures).toEqual(["forbidden-phrase"]);
    expect(s.passed).toBe(false);
  });

  it("passes when none of the phrases appears", () => {
    const rec = answer([{ handle: "S1", item: "a", level3: "supported" }]);
    const s = scoreCase(answerCase({ mustNotContain: ["no other note"] }), rec);
    expect(s.phrasesForbidden).toEqual([]);
    expect(s.passed).toBe(true);
  });
});

describe("phrases", () => {
  it("requires each phrase in the answer text, ignoring case", () => {
    const rec = answer([{ handle: "S1", item: "a", level3: "supported" }]);
    const s = scoreCase(answerCase({ mustContain: ["NIGHTLY job", "02:00"] }), rec);
    expect(s.phrasesMissing).toEqual(["02:00"]);
    expect(s.failures).toEqual(["missing-phrase"]);
  });
});

describe("micro-averaged totals", () => {
  it("weights by citations, not by case", () => {
    const big = scoreCase(
      answerCase({ id: "big" }),
      answer([
        { handle: "S1", item: "a", level3: "supported" },
        { handle: "S2", item: "b", level3: "supported" },
        { handle: "S3", item: "c", level3: "supported" },
      ]),
    );
    const small = scoreCase(
      answerCase({ id: "small" }),
      answer([{ handle: "S1", item: "a", level3: "unsupported" }]),
    );
    // Micro: 3 of 4 supported. A macro average of the two cases would give 0.5.
    expect(scoreTotals([big, small])).toMatchObject({
      cases: 2,
      passed: 1,
      citationPrecision: 0.75,
    });
  });

  it("is empty for no cases", () => {
    expect(scoreTotals([])).toMatchObject({
      cases: 0,
      citationPrecision: null,
      abstentionAccuracy: null,
    });
  });
});

describe("thresholds", () => {
  const bad = scoreCase(
    answerCase({ id: "bad", mustCite: ["a", "z"] }),
    answer([
      { handle: "S1", item: "a", level3: "supported" },
      { handle: "S2", item: "b", level3: "unsupported" },
      { handle: "S3", item: "c", level3: "not-verified", reason: "parse" },
    ]),
  );
  const good = scoreCase(abstainCase({ id: "good" }), abstained());
  const totals = scoreTotals([bad, good]);

  it("passes when every threshold holds", () => {
    expect(
      checkThresholds(totals, [bad, good], {
        minAbstentionAccuracy: 1,
        minCitationPrecision: 0.5,
      }),
    ).toEqual([]);
  });

  it("names the cases behind each missed threshold", () => {
    const out = checkThresholds(totals, [bad, good], {
      minCitationPrecision: 0.9,
      minCitationRecall: 1,
      minJudgeVerifiedRate: 1,
      maxParseReasons: 0,
      maxFailedCases: 0,
    });
    expect(out.map((f) => [f.metric, f.caseIds])).toEqual([
      ["citationPrecision", ["bad"]],
      ["citationRecall", ["bad"]],
      ["judgeVerifiedRate", ["bad"]],
      ["parseReasons", ["bad"]],
      ["failedCases", ["bad"]],
    ]);
    expect(out[0]).toMatchObject({ want: ">= 90.0%", got: "50.0%" });
  });

  it("misses a minimum when there is no data, and gates latency", () => {
    const none = scoreTotals([good]);
    expect(checkThresholds(none, [good], { minCitationRecall: 0.5 })[0]?.got).toBe("no data");
    const timed = scoreTotals([{ ...good, answerMs: 50 }]);
    expect(checkThresholds(timed, [good], { maxMeanAnswerMs: 10 })[0]).toMatchObject({
      metric: "meanAnswerMs",
      got: "50 ms",
    });
  });
});

describe("provenance accuracy (spec 069 T008)", () => {
  const withProvenance = (values: readonly (Provenance | null)[]): AnswerRecord => {
    const a = answer(
      values.map((_, i) => ({
        handle: `S${i + 1}`,
        item: "runbook",
        level3: "supported" as const,
      })),
    );
    return {
      ...a,
      sentences: a.sentences.map((s, i) => ({ ...s, provenance: values[i] ?? null })),
    };
  };
  const declared = (map: Record<string, Provenance>): GoldenAnswerCase =>
    answerCase({ mustCite: ["runbook"], expectProvenance: map });

  it("scores each declared phrase by the sentence that contains it", () => {
    const a = withProvenance(["documented", "inferred"]);
    const score = scoreCase(
      declared({ "statement 0": "documented", "statement 1": "inferred" }),
      a,
    );
    expect(score.provenance).toEqual({ declared: 2, correct: 2, wrong: [] });
    expect(score.passed).toBe(true);
  });

  it("fails the case and names the phrase when the value differs", () => {
    const a = withProvenance(["documented", "documented"]);
    const score = scoreCase(
      declared({ "statement 0": "documented", "statement 1": "inferred" }),
      a,
    );
    expect(score.provenance).toEqual({ declared: 2, correct: 1, wrong: ["statement 1"] });
    expect(score.failures).toContain("wrong-provenance");
    expect(score.passed).toBe(false);
  });

  it("counts a phrase no sentence contains as wrong, and an abstention as all wrong", () => {
    const a = withProvenance(["documented"]);
    expect(scoreCase(declared({ "not there": "documented" }), a).provenance?.wrong).toEqual([
      "not there",
    ]);
    expect(scoreCase(declared({ x: "observed", y: "inferred" }), abstained()).provenance).toEqual({
      declared: 2,
      correct: 0,
      wrong: ["x", "y"],
    });
  });

  it("is null for a case that declares nothing, and totals pool declared phrases", () => {
    const a = withProvenance(["documented", "inferred"]);
    expect(scoreCase(answerCase(), a).provenance).toBeNull();
    const s1 = scoreCase(declared({ "statement 0": "documented" }), a);
    const s2 = scoreCase(declared({ "statement 0": "observed", "statement 1": "inferred" }), a);
    const none = scoreCase(answerCase(), a);
    expect(scoreTotals([s1, s2, none]).provenanceAccuracy).toBeCloseTo(2 / 3);
    expect(scoreTotals([none]).provenanceAccuracy).toBeNull();
  });

  it("gates on minProvenanceAccuracy and names the cases", () => {
    const a = withProvenance(["documented"]);
    const bad = scoreCase(declared({ "statement 0": "observed" }), a);
    const totals = scoreTotals([bad]);
    const failures = checkThresholds(totals, [bad], { minProvenanceAccuracy: 1 });
    expect(failures).toEqual([
      { metric: "provenanceAccuracy", want: ">= 100.0%", got: "0.0%", caseIds: ["c1"] },
    ]);
  });
});
