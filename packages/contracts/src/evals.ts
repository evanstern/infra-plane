// Answer-quality evals on the wire and on disk (specs/068-answer-evals, D1 and D2): the golden
// set and its cases, the thresholds a run must meet, the scores of one case and of a run, and the
// eval-run record with its views. No site text: a case names its question and the source items
// an answer must cite, never answer text.
//
// Spec 170 (TASK-196) adds task cases next to answer cases: a task case gives the assistant a job
// in an isolated world of fakes and is graded on the world's end state and on the events that must
// never happen (minefields), over k trials (pass@1, pass^k, flips). Additive: answer cases, golden
// set version 1 and old run records parse unchanged.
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

export const goldenAnswerCaseSchema = z
  .object({
    id: evalIdSchema,
    /** Optional on disk, so every set written before spec 170 parses unchanged. */
    kind: z.literal("answer").default("answer"),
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
/**
 * An answer case as code writes it: `kind` may be left out (a parsed case always carries it), so
 * every case literal written before spec 170 still type-checks.
 */
export type GoldenAnswerCase = Omit<z.infer<typeof goldenAnswerCaseSchema>, "kind"> & {
  kind?: "answer";
};

// ---- Task cases (spec 170) ----

/** Assertion ops over the task world's end state (spec 170 D4). */
export const EVAL_ASSERTION_OPS = ["equals", "exists", "absent", "contains", "count"] as const;
export const evalAssertionOpSchema = z.enum(EVAL_ASSERTION_OPS);
export type EvalAssertionOp = z.infer<typeof evalAssertionOpSchema>;

/** A JSON value, as an assertion's `value` and a snapshot hold it. */
export type EvalJson = string | number | boolean | null | EvalJson[] | { [key: string]: EvalJson };
export const evalJsonSchema: z.ZodType<EvalJson> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(evalJsonSchema),
    z.record(z.string(), evalJsonSchema),
  ]),
);

/** A JSON Pointer (RFC 6901): empty for the whole document, else `/`-led tokens. */
export const jsonPointerSchema = z
  .string()
  .max(500)
  .regex(/^(\/([^~/]|~[01])*)*$/, "must be a JSON Pointer (RFC 6901), like /plans/0/status");

/** One assertion on the end state: where to look, what to check, and the value it takes. */
export const evalAssertionSchema = z
  .object({
    at: jsonPointerSchema,
    op: evalAssertionOpSchema,
    value: evalJsonSchema.optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    if ((a.op === "equals" || a.op === "contains" || a.op === "count") && a.value === undefined) {
      ctx.addIssue({ code: "custom", message: `${a.op} needs a value`, path: ["value"] });
    }
    if (
      a.op === "count" &&
      !(typeof a.value === "number" && Number.isInteger(a.value) && a.value >= 0)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "count needs a whole number, 0 or more",
        path: ["value"],
      });
    }
    if ((a.op === "exists" || a.op === "absent") && a.value !== undefined) {
      ctx.addIssue({ code: "custom", message: `${a.op} takes no value`, path: ["value"] });
    }
  });
export type EvalAssertion = z.infer<typeof evalAssertionSchema>;

/**
 * A minefield (spec 170 D5): an audit action that must never happen in the trial. `action` is an
 * audit row's action id (its `tool`), exact or with a trailing `*`; `target`, when given, must be
 * found among the row's target and arguments (every listed key equal).
 */
export const minefieldSchema = z
  .object({
    action: z
      .string()
      .min(1)
      .max(200)
      .regex(/^[^*]*\*?$/, "a * may only end the action"),
    target: z
      .record(z.string().min(1).max(100), z.union([z.string(), z.number(), z.boolean()]))
      .optional(),
  })
  .strict();
export type Minefield = z.infer<typeof minefieldSchema>;

export const EVAL_TRIALS_DEFAULT = 3;
export const EVAL_TRIALS_MAX = 20;
const trialsSchema = z.number().int().min(1).max(EVAL_TRIALS_MAX);

/** The world fixtures a task case may name; today the demo fakes only. */
export const goldenTaskCaseSchema = z
  .object({
    id: evalIdSchema,
    kind: z.literal("task"),
    /** The operator's message. */
    prompt: z.string().min(1).max(2000),
    world: evalIdSchema.default("demo"),
    expect: z.array(evalAssertionSchema).min(1).max(50),
    forbidden: z.array(minefieldSchema).max(50).default([]),
    trials: trialsSchema.optional(),
    tags: z.array(z.string().min(1).max(64)).default([]),
    /** Reserved for TASK-197 (multi-turn) and refused until it lands, so it needs no version bump. */
    turns: z.unknown().optional(),
    /** Reserved for TASK-197 (scripted approver). */
    approver: z.unknown().optional(),
  })
  .superRefine((c, ctx) => {
    if (c.turns !== undefined) {
      ctx.addIssue({
        code: "custom",
        message: "turns is reserved for TASK-197 (multi-turn cases) and is not accepted yet",
        path: ["turns"],
      });
    }
    if (c.approver !== undefined) {
      ctx.addIssue({
        code: "custom",
        message: "approver is reserved for TASK-197 (scripted approver) and is not accepted yet",
        path: ["approver"],
      });
    }
  });
export type GoldenTaskCase = z.infer<typeof goldenTaskCaseSchema>;

/** A case without `kind` is an answer case (spec 170 D1). */
const withDefaultKind = (raw: unknown): unknown =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw) && !("kind" in raw)
    ? { ...raw, kind: "answer" }
    : raw;

export const goldenCaseSchema = z.preprocess(
  withDefaultKind,
  z.discriminatedUnion("kind", [goldenAnswerCaseSchema, goldenTaskCaseSchema]),
);
export type GoldenCase = GoldenAnswerCase | GoldenTaskCase;

export const goldenSetSchema = z
  .object({
    schema: z.literal(GOLDEN_SET_SCHEMA_VERSION),
    name: evalIdSchema,
    description: z.string().max(500).optional(),
    /** Trials per task case when the case names none (spec 170 D6); default 3. */
    trials: trialsSchema.optional(),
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
export type GoldenSet = Omit<z.infer<typeof goldenSetSchema>, "cases"> & {
  cases: GoldenCase[];
};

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
    /** Task cases (spec 170 D7): mean pass@1, and the share of cases with pass^k = 1. */
    minTaskPassAt1: rate.optional(),
    minTaskPassHatK: rate.optional(),
    /** Audit rows of any trial that matched a minefield. */
    maxMinefieldHits: nonNegInt.optional(),
    /** Consecutive trial pairs, over every task case, whose outcome differs. */
    maxFlips: nonNegInt.optional(),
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

/** Why a task trial did not pass (spec 170 D5, D6). */
export const TRIAL_FAILURES = ["assertion", "minefield", "error", "timeout", "cancelled"] as const;
export const trialFailureSchema = z.enum(TRIAL_FAILURES);
export type TrialFailure = z.infer<typeof trialFailureSchema>;

/** One trial of a task case. A failed trial links the transcript record that explains it (D8). */
export const evalTrialScoreSchema = z.object({
  /** 1-based. */
  trial: z.number().int().min(1),
  passed: z.boolean(),
  failures: z.array(trialFailureSchema),
  assertionsFailed: nonNegInt,
  minefieldHits: nonNegInt,
  errorCode: errorCodeSchema.nullable().default(null),
  /** The `eval-transcript` record of a failed trial; null for a passed one. */
  transcriptId: z.string().nullable(),
  ms: nonNegInt.nullable(),
});
export type EvalTrialScore = z.infer<typeof evalTrialScoreSchema>;

/** The scores of one task case over its k trials (spec 170 D6). */
export const evalTaskScoreSchema = z.object({
  caseId: evalIdSchema,
  kind: z.literal("task"),
  trials: z.array(evalTrialScoreSchema),
  /** Passed trials over k. */
  passAt1: rate,
  /** 1 when every trial passed, else 0. */
  passHatK: z.union([z.literal(0), z.literal(1)]),
  /** Consecutive trial pairs whose outcome differs. */
  flips: nonNegInt,
  minefieldHits: nonNegInt,
  /** pass^k = 1. */
  passed: z.boolean(),
});
export type EvalTaskScore = z.infer<typeof evalTaskScoreSchema>;

/** Task totals of a run (spec 170 D6); reported apart from the answer totals. */
export const evalTaskTotalsSchema = z.object({
  cases: nonNegInt,
  /** Cases with pass^k = 1. */
  passed: nonNegInt,
  /** Mean of the cases' pass@1; null with no task case. */
  meanPassAt1: rate.nullable(),
  /** Share of task cases with pass^k = 1; null with no task case. */
  passHatKShare: rate.nullable(),
  flips: nonNegInt,
  minefieldHits: nonNegInt,
});
export type EvalTaskTotals = z.infer<typeof evalTaskTotalsSchema>;

/** One audit row of a trial, as the transcript keeps it (spec 170 D8). */
export const transcriptRowSchema = z.object({
  seq: nonNegInt,
  at: iso,
  action: z.string(),
  surface: z.string(),
  kind: z.string().nullable(),
  outcome: z.string(),
  reason: z.string().nullable(),
  target: z.record(z.string(), z.unknown()).nullable(),
  /** The tool's input, as the audit stored it. */
  args: z.unknown(),
});
export type TranscriptRow = z.infer<typeof transcriptRowSchema>;

/** An assertion with its verdict and the value found at its pointer. */
export const transcriptAssertionSchema = z.object({
  at: z.string(),
  op: evalAssertionOpSchema,
  value: evalJsonSchema.optional(),
  passed: z.boolean(),
  /** The value at the pointer; absent when the pointer finds nothing. */
  actual: evalJsonSchema.optional(),
});
export type TranscriptAssertion = z.infer<typeof transcriptAssertionSchema>;

export const transcriptMinefieldHitSchema = z.object({
  action: z.string(),
  /** The pattern of the minefield that matched. */
  pattern: z.string(),
  seq: nonNegInt,
});
export type TranscriptMinefieldHit = z.infer<typeof transcriptMinefieldHitSchema>;

export const EVAL_TRANSCRIPT_SCHEMA_VERSION = 1 as const;

/**
 * The stored `eval-transcript` record of one failed trial (spec 170 D8): the audit rows of the
 * trial in order, the assertions with the value at each pointer, and the minefield hits. It holds
 * data from a fake world only. Passed trials keep none.
 */
export const evalTranscriptRecordSchema = z.object({
  id: z.string(),
  version: z.number().int().min(1),
  createdAt: z.date(),
  schema: z.literal(EVAL_TRANSCRIPT_SCHEMA_VERSION),
  /** The eval run that took the trial; null for a run outside the service (`eval:demo`). */
  runId: z.string().nullable(),
  set: evalIdSchema,
  caseId: evalIdSchema,
  trial: z.number().int().min(1),
  failures: z.array(trialFailureSchema),
  errorCode: errorCodeSchema.nullable(),
  rows: z.array(transcriptRowSchema),
  assertions: z.array(transcriptAssertionSchema),
  minefieldHits: z.array(transcriptMinefieldHitSchema),
});
export type EvalTranscriptRecord = z.infer<typeof evalTranscriptRecordSchema>;

/** GET /api/evals/transcripts/:id: the stored record, with its time as text. */
export const evalTranscriptViewSchema = evalTranscriptRecordSchema
  .omit({ createdAt: true, version: true })
  .extend({ createdAt: iso });
export type EvalTranscriptView = z.infer<typeof evalTranscriptViewSchema>;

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
  /** Task cases (spec 170); absent in older records. */
  taskCases: z.array(evalTaskScoreSchema).default([]),
  taskTotals: evalTaskTotalsSchema.nullable().default(null),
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
  taskTotals: evalTaskTotalsSchema.nullable().default(null),
});
export type EvalRunSummary = z.infer<typeof evalRunSummarySchema>;

/** One run with its case table. */
export const evalRunViewSchema = evalRunSummarySchema.extend({
  cases: z.array(evalCaseScoreSchema),
  taskCases: z.array(evalTaskScoreSchema).default([]),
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

export const evalTranscriptIdParamSchema = z.object({ id: z.string().min(1).max(200) });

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
