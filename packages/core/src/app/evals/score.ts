// Scoring of answer-quality evals (spec 068, D2): five metrics from one answer record per case,
// and micro-averaged totals over cases. Pure: no store, no clock, no model.
import type {
  CitationCounts,
  ErrorCode,
  EvalCaseScore,
  EvalFailure,
  EvalThresholds,
  EvalTotals,
  GoldenAnswerCase,
  Level3Reason,
  ThresholdFailure,
} from "@infra-plane/contracts";
import type { AnswerRecord } from "../../domain/answer.js";

export const emptyCounts = (): CitationCounts => ({
  total: 0,
  supported: 0,
  unsupported: 0,
  notVerified: 0,
  checking: 0,
  reasons: {},
});

/** What the runner saw besides the record. */
export interface CaseObservation {
  /** Time to the standing answer, and the judge's time after it. */
  readonly answerMs?: number | null;
  readonly judgeMs?: number | null;
  /** The turn produced no answer record to score. */
  readonly failure?: {
    readonly failure: Extract<EvalFailure, "error" | "timeout" | "cancelled">;
    readonly code: ErrorCode | null;
  };
  readonly answerId?: string | null;
}

/** Citations that count: those of an answer that stands, headings excluded. */
const standing = (a: AnswerRecord): boolean => a.state === "answered" && !a.retracted;

export const countCitations = (a: AnswerRecord): CitationCounts => {
  const out = emptyCounts();
  if (!standing(a)) return out;
  const reasons: Partial<Record<Level3Reason, number>> = {};
  for (const s of a.sentences) {
    if (s.heading) continue;
    for (const c of s.citations) {
      out.total++;
      if (c.level3 === "supported") out.supported++;
      else if (c.level3 === "unsupported") out.unsupported++;
      else if (c.level3 === "checking") out.checking++;
      else {
        out.notVerified++;
        if (c.level3Reason) reasons[c.level3Reason] = (reasons[c.level3Reason] ?? 0) + 1;
      }
    }
  }
  out.reasons = reasons;
  return out;
};

/** `mustCite` entries the answer cited. An entry is an item id or `source:item`. */
const citedItems = (a: AnswerRecord): Set<string> => {
  const handles = new Map(a.handles.map((h) => [h.handle, h]));
  const out = new Set<string>();
  if (!standing(a)) return out;
  for (const s of a.sentences) {
    if (s.heading) continue;
    for (const c of s.citations) {
      const h = handles.get(c.handle);
      if (!h) continue;
      out.add(h.itemId);
      out.add(`${h.source}:${h.itemId}`);
    }
  }
  return out;
};

const answerText = (a: AnswerRecord): string =>
  standing(a)
    ? a.sentences
        .filter((s) => !s.heading)
        .map((s) => s.text)
        .join(" ")
        .toLowerCase()
    : "";

/**
 * Provenance of the phrases a case declares (spec 069 D7): each phrase is found in the first
 * claim sentence that contains it (case-insensitive) and scores when that sentence carries the
 * declared value. A phrase no sentence contains, or an answer that does not stand, scores wrong.
 * Null when the case declares none.
 */
const scoreProvenance = (
  c: GoldenAnswerCase,
  a: AnswerRecord | null,
): EvalCaseScore["provenance"] => {
  const declared = Object.entries(c.expectProvenance ?? {});
  if (declared.length === 0) return null;
  const sentences = a && standing(a) ? a.sentences.filter((s) => !s.heading) : [];
  const wrong = declared
    .filter(([phrase, value]) => {
      const needle = phrase.toLowerCase();
      const hit = sentences.find((s) => s.text.toLowerCase().includes(needle));
      return hit?.provenance !== value;
    })
    .map(([phrase]) => phrase);
  return { declared: declared.length, correct: declared.length - wrong.length, wrong };
};

/** Scores one case from its answer record (null when the turn never produced one). */
export const scoreCase = (
  c: GoldenAnswerCase,
  answer: AnswerRecord | null,
  obs: CaseObservation = {},
): EvalCaseScore => {
  const base = {
    caseId: c.id,
    expect: c.expect,
    answerId: obs.answerId ?? answer?.id ?? null,
    conversationId: answer?.conversationId ?? null,
    answerMs: obs.answerMs ?? null,
    judgeMs: obs.judgeMs ?? null,
  };
  const required = c.mustCite.length;
  const fail = (
    failure: EvalFailure,
    code: ErrorCode | null,
    a: AnswerRecord | null,
  ): EvalCaseScore => ({
    ...base,
    outcome: "error",
    errorCode: code,
    abstentionCorrect: false,
    citations: a ? countCitations(a) : emptyCounts(),
    mustCite: { required, cited: 0, missing: [...c.mustCite] },
    phrasesMissing: [...c.mustContain],
    phrasesForbidden: [],
    provenance: scoreProvenance(c, null),
    passed: false,
    failures: [failure],
  });

  if (obs.failure) return fail(obs.failure.failure, obs.failure.code, answer);
  if (!answer) return fail("error", "internal", null);
  if (answer.state === "model-unavailable") return fail("error", "model-unavailable", answer);
  if (answer.state !== "answered" && answer.state !== "abstained") {
    return fail("error", "internal", answer);
  }

  const answered = standing(answer);
  const outcome = answered ? "answered" : "abstained";
  const abstentionCorrect = (c.expect === "answer") === answered;
  const citations = countCitations(answer);
  const cited = citedItems(answer);
  const missing = c.mustCite.filter((m) => !cited.has(m));
  const text = answerText(answer);
  const phrasesMissing = c.mustContain.filter((p) => !text.includes(p.toLowerCase()));
  const phrasesForbidden = c.mustNotContain.filter((p) => text.includes(p.toLowerCase()));

  const provenance = scoreProvenance(c, answer);
  const failures: EvalFailure[] = [];
  if (!abstentionCorrect) failures.push("wrong-abstention");
  if (answered && c.expect === "answer") {
    if (missing.length > 0) failures.push("missing-citation");
    if (phrasesMissing.length > 0) failures.push("missing-phrase");
    if (phrasesForbidden.length > 0) failures.push("forbidden-phrase");
    if (citations.unsupported > 0) failures.push("unsupported-citation");
    if (citations.checking > 0) failures.push("judge-unsettled");
    if (provenance && provenance.wrong.length > 0) failures.push("wrong-provenance");
  } else if (!abstentionCorrect && c.expect === "answer") {
    // Abstained although an answer was expected: the required items were not cited either.
    if (missing.length > 0) failures.push("missing-citation");
  }

  return {
    ...base,
    outcome,
    errorCode: null,
    abstentionCorrect,
    citations,
    mustCite: { required, cited: required - missing.length, missing },
    phrasesMissing,
    phrasesForbidden,
    provenance,
    passed: failures.length === 0,
    failures,
  };
};

const ratio = (num: number, den: number): number | null => (den === 0 ? null : num / den);

const latency = (xs: readonly number[]): EvalTotals["answerLatency"] =>
  xs.length === 0
    ? null
    : {
        meanMs: Math.round(xs.reduce((a, b) => a + b, 0) / xs.length),
        maxMs: Math.max(...xs),
      };

/** Run totals: micro-averages, so a case with more citations weighs more. */
export const scoreTotals = (cases: readonly EvalCaseScore[]): EvalTotals => {
  const citations = emptyCounts();
  const reasons: Partial<Record<Level3Reason, number>> = {};
  let required = 0;
  let cited = 0;
  let correct = 0;
  let provDeclared = 0;
  let provCorrect = 0;
  const answerMs: number[] = [];
  const judgeMs: number[] = [];
  for (const c of cases) {
    citations.total += c.citations.total;
    citations.supported += c.citations.supported;
    citations.unsupported += c.citations.unsupported;
    citations.notVerified += c.citations.notVerified;
    citations.checking += c.citations.checking;
    for (const [k, n] of Object.entries(c.citations.reasons)) {
      reasons[k as Level3Reason] = (reasons[k as Level3Reason] ?? 0) + n;
    }
    required += c.mustCite.required;
    cited += c.mustCite.cited;
    if (c.abstentionCorrect) correct++;
    provDeclared += c.provenance?.declared ?? 0;
    provCorrect += c.provenance?.correct ?? 0;
    if (c.answerMs !== null) answerMs.push(c.answerMs);
    if (c.judgeMs !== null) judgeMs.push(c.judgeMs);
  }
  citations.reasons = reasons;
  const judged = citations.supported + citations.unsupported;
  return {
    cases: cases.length,
    passed: cases.filter((c) => c.passed).length,
    citationPrecision: ratio(citations.supported, judged),
    citationRecall: ratio(cited, required),
    abstentionAccuracy: ratio(correct, cases.length),
    judgeVerifiedRate: ratio(judged, citations.total),
    provenanceAccuracy: ratio(provCorrect, provDeclared),
    citations,
    answerLatency: latency(answerMs),
    judgeLatency: latency(judgeMs),
  };
};

const pct = (n: number | null): string => (n === null ? "no data" : `${(n * 100).toFixed(1)}%`);

/**
 * The thresholds a run missed, each with the cases that account for it. A rate with no data
 * misses its minimum. Cases that did not pass are named when `maxFailedCases` is exceeded.
 */
export const checkThresholds = (
  totals: EvalTotals,
  cases: readonly EvalCaseScore[],
  t: EvalThresholds,
): ThresholdFailure[] => {
  const out: ThresholdFailure[] = [];
  const ids = (pick: (c: EvalCaseScore) => boolean): string[] =>
    cases.filter(pick).map((c) => c.caseId);
  const min = (metric: string, want: number | undefined, got: number | null, who: string[]) => {
    if (want === undefined) return;
    if (got === null || got < want) {
      out.push({ metric, want: `>= ${pct(want)}`, got: pct(got), caseIds: who });
    }
  };
  min(
    "citationPrecision",
    t.minCitationPrecision,
    totals.citationPrecision,
    ids((c) => c.citations.unsupported > 0),
  );
  min(
    "citationRecall",
    t.minCitationRecall,
    totals.citationRecall,
    ids((c) => c.mustCite.missing.length > 0),
  );
  min(
    "abstentionAccuracy",
    t.minAbstentionAccuracy,
    totals.abstentionAccuracy,
    ids((c) => !c.abstentionCorrect),
  );
  min(
    "judgeVerifiedRate",
    t.minJudgeVerifiedRate,
    totals.judgeVerifiedRate,
    ids((c) => c.citations.notVerified + c.citations.checking > 0),
  );
  min(
    "provenanceAccuracy",
    t.minProvenanceAccuracy,
    totals.provenanceAccuracy,
    ids((c) => (c.provenance?.wrong.length ?? 0) > 0),
  );
  const parse = totals.citations.reasons.parse ?? 0;
  if (t.maxParseReasons !== undefined && parse > t.maxParseReasons) {
    out.push({
      metric: "parseReasons",
      want: `<= ${t.maxParseReasons}`,
      got: String(parse),
      caseIds: ids((c) => (c.citations.reasons.parse ?? 0) > 0),
    });
  }
  const failed = cases.length - totals.passed;
  if (t.maxFailedCases !== undefined && failed > t.maxFailedCases) {
    out.push({
      metric: "failedCases",
      want: `<= ${t.maxFailedCases}`,
      got: String(failed),
      caseIds: ids((c) => !c.passed),
    });
  }
  const max = (metric: string, want: number | undefined, got: number | undefined) => {
    if (want !== undefined && got !== undefined && got > want) {
      out.push({ metric, want: `<= ${want} ms`, got: `${got} ms`, caseIds: [] });
    }
  };
  max("meanAnswerMs", t.maxMeanAnswerMs, totals.answerLatency?.meanMs);
  max("meanJudgeMs", t.maxMeanJudgeMs, totals.judgeLatency?.meanMs);
  return out;
};
