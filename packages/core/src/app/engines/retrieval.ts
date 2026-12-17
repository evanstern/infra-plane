// The Retrieval tab's read model (spec 084 D2-D7): how answers used one engine, counted from the
// stored answer records and the engine-call records. Pure: the caller loads the records, so the
// same figures come out for any engine, thin or rich, reachable or not, and no engine is called.
import type {
  EngineRetrieval,
  EvalCaseScore,
  EvalRunRecord,
  GoldenSet,
  RetrievalCheck,
  RetrievalDay,
  RetrievalDocument,
  RetrievalEvaluation,
  RetrievalMiss,
} from "@infra-plane/contracts";
import type { AnswerRecord, CitationCheck, HandleEntry } from "../../domain/answer.js";
import { scoreTotals } from "../evals/score.js";
import { addLocalDays } from "../scheduler/cadence.js";
import type { EngineCallRecord } from "./records.js";
import {
  DEFAULT_ENGINE_STATE_RULES,
  deriveEngineState,
  type EngineStateRules,
  latencyOf,
} from "./state.js";

export const RETRIEVAL_STAT_DAYS = 7;
export const RETRIEVAL_CHART_DAYS = 14;
export const MOST_CITED_LIMIT = 10;
export const MISSES_LIMIT = 20;
export const QUESTION_MAX = 120;
const LATENCY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const dayFormats = new Map<string, Intl.DateTimeFormat>();
/** The calendar date (YYYY-MM-DD) of an instant in the zone. */
export const dayKey = (at: Date, timeZone: string): string => {
  let f = dayFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dayFormats.set(timeZone, f);
  }
  return f.format(at);
};

/** The start of the records to load: far enough back to cover the 14 chart days in any zone. */
export const retrievalSince = (now: Date, timeZone: string): Date =>
  addLocalDays(now, -(RETRIEVAL_CHART_DAYS + 1), timeZone);

/** The answer-quality inputs: the sets on offer and each set's latest finished run. */
export interface RetrievalEvals {
  readonly sets: readonly GoldenSet[];
  readonly latestRun: (set: string) => Promise<EvalRunRecord | null>;
}

export interface RetrievalInput {
  readonly engine: string;
  readonly deadlineMs: number;
  readonly rules?: EngineStateRules;
  readonly now: Date;
  readonly timeZone: string;
  /** Answer records created in the chart window, any state. */
  readonly answers: readonly AnswerRecord[];
  /** The engine's calls, newest first. */
  readonly calls: readonly EngineCallRecord[];
  readonly evals: RetrievalEvals | null;
}

interface Cite {
  readonly entry: HandleEntry;
  readonly check: CitationCheck | undefined;
}

const citesOf = (engine: string, answer: AnswerRecord): Cite[] => {
  const handles = new Map(answer.handles.map((h) => [h.handle, h]));
  const checks = new Map((answer.freshness ?? []).map((c) => [c.handle, c]));
  const out: Cite[] = [];
  for (const sentence of answer.sentences) {
    for (const c of sentence.citations) {
      const entry = handles.get(c.handle);
      if (entry === undefined || entry.source !== engine) continue;
      out.push({ entry, check: checks.get(c.handle) });
    }
  }
  return out;
};

const checkOf = (c: CitationCheck | undefined): RetrievalCheck | null => {
  if (c === undefined) return null;
  if (c.state === "unknown") return c.reason === "gone" ? "gone" : "unknown";
  return c.state;
};

const newer = (a: AnswerRecord, b: AnswerRecord): boolean =>
  a.createdAt.getTime() > b.createdAt.getTime() ||
  (a.createdAt.getTime() === b.createdAt.getTime() && a.id > b.id);

const evaluationOf = async (
  engine: string,
  evals: RetrievalEvals | null,
): Promise<RetrievalEvaluation | null> => {
  if (evals === null) return null;
  const prefix = `${engine}:`;
  let expected = 0;
  const sets: string[] = [];
  const scored: EvalCaseScore[] = [];
  let lastRunAt: string | null = null;
  for (const set of evals.sets) {
    const ids = new Set(
      set.cases
        .filter((c) => c.kind === "answer" && c.mustCite.some((m) => m.startsWith(prefix)))
        .map((c) => c.id),
    );
    if (ids.size === 0) continue;
    expected += ids.size;
    sets.push(set.name);
    const run = await evals.latestRun(set.name);
    if (run === null) continue;
    scored.push(...run.cases.filter((c) => ids.has(c.caseId)));
    const at = run.finishedAt ?? run.startedAt;
    if (lastRunAt === null || at > lastRunAt) lastRunAt = at;
  }
  if (expected === 0) return null;
  const totals = scoreTotals(scored);
  return {
    expectedCases: expected,
    cases: scored.length,
    passed: totals.passed,
    citationPrecision: totals.citationPrecision,
    lastRunAt,
    sets,
  };
};

export const buildRetrieval = async (input: RetrievalInput): Promise<EngineRetrieval> => {
  const { engine, now, timeZone } = input;
  const nowMs = now.getTime();
  const statStart = addLocalDays(now, -RETRIEVAL_STAT_DAYS, timeZone).getTime();
  const days: string[] = [];
  for (let k = RETRIEVAL_CHART_DAYS - 1; k >= 0; k--) {
    days.push(dayKey(addLocalDays(now, -k, timeZone), timeZone));
  }
  const perDay = new Map<string, number>(days.map((d) => [d, 0]));

  const answers = input.answers
    .filter((a) => a.createdAt.getTime() <= nowMs)
    .sort((a, b) => (newer(a, b) ? -1 : newer(b, a) ? 1 : 0));

  let answered = 0;
  let answersCiting = 0;
  let citations = 0;
  let stale = 0;
  let gone = 0;
  let timeouts = 0;
  let countingFrom: string | null = null;
  const documents = new Map<
    string,
    { count: number; newest: AnswerRecord; entry: HandleEntry; check: CitationCheck | undefined }
  >();
  const misses: RetrievalMiss[] = [];

  for (const answer of answers) {
    const at = answer.createdAt.getTime();
    const inStats = at >= statStart;
    const cites = answer.state === "answered" ? citesOf(engine, answer) : [];
    for (const c of cites) {
      if (c.check && (countingFrom === null || c.check.checkedAt < countingFrom)) {
        countingFrom = c.check.checkedAt;
      }
    }
    const day = dayKey(answer.createdAt, timeZone);
    if (perDay.has(day)) perDay.set(day, (perDay.get(day) ?? 0) + cites.length);
    if (!inStats) continue;

    const routed = answer.sources.routed.includes(engine);
    if (routed && answer.sources.timedOut.includes(engine)) timeouts += 1;
    if (answer.state === "answered") {
      answered += 1;
      if (cites.length > 0) answersCiting += 1;
    }
    for (const c of cites) {
      citations += 1;
      const check = checkOf(c.check);
      if (check === "stale") stale += 1;
      if (check === "gone") gone += 1;
      const doc = documents.get(c.entry.itemId);
      if (doc === undefined) {
        documents.set(c.entry.itemId, { count: 1, newest: answer, entry: c.entry, check: c.check });
        continue;
      }
      doc.count += 1;
      // Answers run newest first, so the first one seen is the newest; only the check can be newer.
      if (c.check && (!doc.check || c.check.checkedAt > doc.check.checkedAt)) doc.check = c.check;
    }

    // Where it did not help (D7): answered or abstained without citing the engine.
    if (cites.length === 0 && (answer.state === "answered" || answer.state === "abstained")) {
      let reason: RetrievalMiss["reason"] | null = null;
      if (routed) {
        reason = answer.sources.timedOut.includes(engine)
          ? "not-in-time"
          : answer.sources.failed.includes(engine)
            ? "failed"
            : "no-hit";
      } else {
        const before = input.calls.filter(
          (call) => call.op === "search" && Date.parse(call.at) < at,
        );
        if (
          deriveEngineState(before, input.deadlineMs, input.rules ?? DEFAULT_ENGINE_STATE_RULES) ===
          "unreachable"
        ) {
          reason = "not-searched-unreachable";
        }
      }
      if (reason !== null && misses.length < MISSES_LIMIT) {
        misses.push({
          answerId: answer.id,
          conversationId: answer.conversationId,
          question: answer.question.slice(0, QUESTION_MAX),
          at: answer.createdAt.toISOString(),
          reason,
        });
      }
    }
  }

  const mostCited: RetrievalDocument[] = [...documents.entries()]
    .map(([itemId, d]) => ({
      itemId,
      title: d.entry.title,
      version: d.entry.ref.version,
      citations: d.count,
      check: checkOf(d.check),
      answerId: d.newest.id,
      conversationId: d.newest.conversationId,
    }))
    .sort(
      (a, b) =>
        b.citations - a.citations ||
        a.title.localeCompare(b.title) ||
        (a.itemId < b.itemId ? -1 : 1),
    )
    .slice(0, MOST_CITED_LIMIT);

  const searches = input.calls.filter(
    (c) => c.op === "search" && Date.parse(c.at) >= nowMs - LATENCY_WINDOW_MS,
  );
  const timed = searches.filter((c) => c.outcome === "ok").map((c) => c.ms);

  const perDayRows: RetrievalDay[] = days.map((day) => ({ day, citations: perDay.get(day) ?? 0 }));
  return {
    engine,
    timeZone,
    stats: {
      answers: answered,
      answersCiting,
      citations,
      stale,
      gone,
      timeouts,
      latency: { ...latencyOf(timed), searches: searches.length },
    },
    countingFrom,
    perDay: perDayRows,
    mostCited,
    evaluation: await evaluationOf(engine, input.evals),
    didNotHelp: misses,
  };
};
