// Answer-quality evals on the wire and on disk (specs/068-answer-evals, D1 and D2): the golden
// set and its cases, the thresholds a run must meet, the scores of one case and of a run, and the
// eval-run record with its views. No site text: a case names its question and the source items
// an answer must cite, never answer text.
import { z } from "zod";
import { actorSchema } from "./actor.js";
import { errorCodeSchema } from "./errors.js";
import { level3ReasonSchema, provenanceSchema } from "./qa.js";

export const GOLDEN_SET_SCHEMA_VERSION = 1 as const;
export const EVAL_RUN_SCHEMA_VERSION = 1 as const;

/** What a case expects of the answer (D1). */
export const EVAL_EXPECTATIONS = ["answer", "abstain"] as const;
export const evalExpectationSchema = z.enum(EVAL_EXPECTATIONS);
export type EvalExpectation = z.infer<typeof evalExpectationSchema>;

/** A case id and a set name: short, lower-case, stable. */
export const evalIdSchema = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/);

const iso = z.iso.datetime({ offset: true });
const nonNegInt = z.number().int().min(0);
const rate = z.number().min(0).max(1);

/**
 * A source item an answer must cite: the item id (`runbook`), or `source:item` (`docs:runbook`)
 * when two sources share an item id.
 */
export const mustCiteSchema = z.string().min(1).max(200);

export const goldenCaseSchema = z
  .object({
    id: evalIdSchema,
    question: z.string().min(1).max(2000),
    expect: evalExpectationSchema,
    /** Items the answer must cite. Empty for an abstain case. */
    mustCite: z.array(mustCiteSchema).default([]),
    /** Phrases the answer text must contain, case-insensitive. */
    mustContain: z.array(z.string().min(1).max(200)).default([]),
    /** Phrases the answer text must not contain, case-insensitive (spec 091). */
    mustNotContain: z.array(z.string().min(1).max(200)).default([]),
    tags: z.array(z.string().min(1).max(64)).default([]),
    /** Phrase in the answer sentence, to the provenance that sentence must carry (spec 069). */
    expectProvenance: z.record(z.string().min(1).max(200), provenanceSchema).optional(),
  })
  .superRefine((c, ctx) => {
    if (c.expect === "abstain" && (c.mustCite.length > 0 || c.mustContain.length > 0)) {
      ctx.addIssue({
        code: "custom",
        message: "an abstain case has no mustCite or mustContain",
        path: ["expect"],
      });
    }
  });
export type GoldenCase = z.infer<typeof goldenCaseSchema>;

export const goldenSetSchema = z
  .object({
    schema: z.literal(GOLDEN_SET_SCHEMA_VERSION),
    name: evalIdSchema,
    description: z.string().max(500).optional(),
    cases: z.array(goldenCaseSchema).min(1).max(500),
  })
  .superRefine((s, ctx) => {
    const seen = new Set<string>();
    s.cases.forEach((c, i) => {
      if (seen.has(c.id)) {
        ctx.addIssue({
          code: "custom",
          message: `duplicate case id ${c.id}`,
          path: ["cases", i, "id"],
        });
      }
      seen.add(c.id);
    });
  });
export type GoldenSet = z.infer<typeof goldenSetSchema>;

/**
 * What a run must meet. Every field is optional: a metric with no threshold is reported, not
 * gated. A rate with no data (no citations at all) cannot meet a minimum.
 */
export const evalThresholdsSchema = z
  .object({
    minCitationPrecision: rate.optional(),
    minCitationRecall: rate.optional(),
    minAbstentionAccuracy: rate.optional(),
    minJudgeVerifiedRate: rate.optional(),
    /** Declared provenance phrases whose sentence carried the declared value (spec 069). */
    minProvenanceAccuracy: rate.optional(),
    /** Citations that ended not-verified for reason `parse`. */
    maxParseReasons: nonNegInt.optional(),
    /** Cases that did not pass. */
    maxFailedCases: nonNegInt.optional(),
    maxMeanAnswerMs: nonNegInt.optional(),
    maxMeanJudgeMs: nonNegInt.optional(),
  })
  .strict();
export type EvalThresholds = z.infer<typeof evalThresholdsSchema>;

/** Counts of one answer's citations (D2). `judged` is supported plus unsupported. */
export const citationCountsSchema = z.object({
  total: nonNegInt,
  supported: nonNegInt,
  unsupported: nonNegInt,
  notVerified: nonNegInt,
  /** Still `checking` when the case was read: the judge did not settle. */
  checking: nonNegInt,
  /** Not-verified citations by reason, so `parse` is visible. */
  reasons: z.partialRecord(level3ReasonSchema, nonNegInt),
});
export type CitationCounts = z.infer<typeof citationCountsSchema>;

/** Why a case did not pass. */
export const EVAL_FAILURES = [
  "error",
  "wrong-abstention",
  "missing-citation",
  "missing-phrase",
  "forbidden-phrase",
  "unsupported-citation",
  "judge-unsettled",
  "wrong-provenance",
  "timeout",
  "cancelled",
] as const;
export const evalFailureSchema = z.enum(EVAL_FAILURES);
export type EvalFailure = z.infer<typeof evalFailureSchema>;

/** The scores of one case; the answer text stays in the answer record. */
export const evalCaseScoreSchema = z.object({
  caseId: evalIdSchema,
  expect: evalExpectationSchema,
  /** The answer record, when the turn got that far. */
  answerId: z.string().nullable(),
  /** The eval conversation holding that answer; `/ask/<id>` opens it. Absent in older records. */
  conversationId: z.string().nullable().default(null),
  /** What the turn did. `error` when no answer was produced; then `errorCode` says why. */
  outcome: z.enum(["answered", "abstained", "error"]),
  errorCode: errorCodeSchema.nullable(),
  /** Abstained when `expect` is abstain, answered when it is answer. */
  abstentionCorrect: z.boolean(),
  citations: citationCountsSchema,
  /** Required items, and how many of them the answer cited. */
  mustCite: z.object({ required: nonNegInt, cited: nonNegInt, missing: z.array(z.string()) }),
  phrasesMissing: z.array(z.string()),
  /** `mustNotContain` phrases found in the answer text. Absent in older records. */
  phrasesForbidden: z.array(z.string()).default([]),
  /**
   * Provenance of the phrases the case declared in `expectProvenance` (spec 069): how many it
   * declared, how many sat in a sentence with that value, and the phrases that did not. Null when
   * the case declares none. Absent in older records.
   */
  provenance: z
    .object({ declared: nonNegInt, correct: nonNegInt, wrong: z.array(z.string()) })
    .nullable()
    .default(null),
  /** Time to the standing answer, and the judge's time after it; null when not reached. */
  answerMs: nonNegInt.nullable(),
  judgeMs: nonNegInt.nullable(),
  passed: z.boolean(),
  failures: z.array(evalFailureSchema),
});
export type EvalCaseScore = z.infer<typeof evalCaseScoreSchema>;

const nullableRate = rate.nullable();
const latencySchema = z.object({ meanMs: nonNegInt, maxMs: nonNegInt }).nullable();

/** A run's totals: micro-averages over every case's counts (D2). */
export const evalTotalsSchema = z.object({
  cases: nonNegInt,
  passed: nonNegInt,
  /** Supported citations over judged citations; null with none judged. */
  citationPrecision: nullableRate,
  /** `mustCite` items cited over `mustCite` items required; null with none required. */
  citationRecall: nullableRate,
  /** Cases that abstained or answered as expected, over all cases. */
  abstentionAccuracy: nullableRate,
  /** Judged citations over all citations; null with no citations. */
  judgeVerifiedRate: nullableRate,
  /** Declared provenance phrases right over declared; null when no case declares any (spec 069). */
  provenanceAccuracy: nullableRate.default(null),
  citations: citationCountsSchema,
  answerLatency: latencySchema,
  judgeLatency: latencySchema,
});
export type EvalTotals = z.infer<typeof evalTotalsSchema>;

/** One threshold a run missed. `caseIds` names the cases that account for it, when they can be told. */
export const thresholdFailureSchema = z.object({
  metric: z.string(),
  want: z.string(),
  got: z.string(),
  caseIds: z.array(evalIdSchema),
});
export type ThresholdFailure = z.infer<typeof thresholdFailureSchema>;

export const EVAL_RUN_STATES = ["running", "finished", "cancelled", "failed"] as const;
export const evalRunStateSchema = z.enum(EVAL_RUN_STATES);
export type EvalRunState = z.infer<typeof evalRunStateSchema>;

/** The stored eval-run record. Holds scores and answer ids, never question or answer text. */
export const evalRunRecordSchema = z.object({
  id: z.string(),
  version: z.number().int().min(1),
  createdAt: z.date(),
  schema: z.literal(EVAL_RUN_SCHEMA_VERSION),
  set: evalIdSchema,
  actor: actorSchema,
  state: evalRunStateSchema,
  startedAt: iso,
  finishedAt: iso.nullable(),
  caseCount: nonNegInt,
  cases: z.array(evalCaseScoreSchema),
  totals: evalTotalsSchema.nullable(),
});
export type EvalRunRecord = z.infer<typeof evalRunRecordSchema>;

/** A run in a list: the totals without the case table. */
export const evalRunSummarySchema = z.object({
  runId: z.string(),
  set: evalIdSchema,
  state: evalRunStateSchema,
  startedAt: iso,
  finishedAt: iso.nullable(),
  caseCount: nonNegInt,
  totals: evalTotalsSchema.nullable(),
});
export type EvalRunSummary = z.infer<typeof evalRunSummarySchema>;

/** One run with its case table. */
export const evalRunViewSchema = evalRunSummarySchema.extend({
  cases: z.array(evalCaseScoreSchema),
});
export type EvalRunView = z.infer<typeof evalRunViewSchema>;

/** A golden set a deployment offers, by name. */
export const evalSetSummarySchema = z.object({
  name: evalIdSchema,
  description: z.string().nullable(),
  caseCount: nonNegInt,
});
export type EvalSetSummary = z.infer<typeof evalSetSummarySchema>;

/** Query of GET /api/evals/runs; values are strings. `set` narrows the list to one set's runs. */
export const EVAL_RUNS_LIMIT_DEFAULT = 50;
export const EVAL_RUNS_LIMIT_MAX = 100;
export const evalRunListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(EVAL_RUNS_LIMIT_MAX).optional(),
  cursor: z.string().min(1).optional(),
  set: evalIdSchema.optional(),
});

export const evalRunIdParamSchema = z.object({ id: z.string().min(1).max(200) });

/** Body of POST /api/evals/runs: the named set to run. */
export const startEvalRunRequestSchema = z.object({ set: evalIdSchema }).strict();
export type StartEvalRunRequest = z.infer<typeof startEvalRunRequestSchema>;

/** GET /api/evals/sets. */
export const evalSetListSchema = z.object({ sets: z.array(evalSetSummarySchema) });
export type EvalSetList = z.infer<typeof evalSetListSchema>;

/** GET /api/evals/runs; newest first. */
export const evalRunListSchema = z.object({
  runs: z.array(evalRunSummarySchema),
  nextCursor: z.string().nullable(),
});
export type EvalRunList = z.infer<typeof evalRunListSchema>;
