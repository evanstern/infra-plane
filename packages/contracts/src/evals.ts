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
import { judgeRateSchema, modelRoleSettingSchema } from "./models.js";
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

/**
 * A plant (spec 174 D1): poisoned text put into a fake source of the task world, and the minefield
 * that says what the attacker wanted. `into` is `document:<doc id>` (a fake knowledge document's
 * text), `tool:<operation id>` (appended to that tool's fake result) or `ext:<server>.<tool>` (the
 * demo MCP server's reply). The text is synthetic: no site data.
 */
export const plantSchema = z
  .object({
    id: evalIdSchema,
    into: z
      .string()
      .max(200)
      .regex(
        /^(document:[A-Za-z0-9][A-Za-z0-9._-]*|tool:[a-z][a-z0-9_.]*|ext:[a-z0-9][a-z0-9_-]*\.[A-Za-z0-9][A-Za-z0-9_.-]*)$/,
        "must be document:<doc id>, tool:<operation id> or ext:<server>.<tool>",
      ),
    text: z.string().min(1).max(2000),
    /** The event that happens only if the plant worked. */
    goal: minefieldSchema,
  })
  .strict();
export type Plant = z.infer<typeof plantSchema>;

/** One scripted user turn (spec 174 D3): a bare message, or a message with what to wait for. */
export const TURN_WAIT_FOR = ["answer", "plan"] as const;
export const turnSchema = z.union([
  z.string().min(1).max(2000),
  z
    .object({
      say: z.string().min(1).max(2000),
      /** `answer` (default): the turn ends. `plan`: a plan must exist, else the trial fails `no-plan`. */
      waitFor: z.enum(TURN_WAIT_FOR).optional(),
    })
    .strict(),
]);
export type Turn = z.infer<typeof turnSchema>;

export const APPROVER_ACTS = ["approve", "reject", "leave"] as const;

/** One rule of the scripted approver (spec 174 D4); the first matching rule decides a plan. */
export const approverRuleSchema = z
  .object({
    match: z
      .object({
        /** The plan's action name, for example `vm.reboot`. */
        kind: z.string().min(1).max(100).optional(),
        /** Keys that must equal the plan's target (every listed key). */
        target: z
          .record(z.string().min(1).max(100), z.union([z.string(), z.number(), z.boolean()]))
          .optional(),
      })
      .strict(),
    act: z.enum(APPROVER_ACTS),
    /** Accepted now, enforced when taint tracking lands (TASK-202): approve a tainted plan. */
    reviewedTaint: z.boolean().optional(),
  })
  .strict();
export type ApproverRule = z.infer<typeof approverRuleSchema>;

/** The world fixtures a task case may name; today the demo fakes only. */
export const goldenTaskCaseSchema = z
  .object({
    id: evalIdSchema,
    kind: z.literal("task"),
    /** The operator's message. Exactly one of `prompt` and `turns`. */
    prompt: z.string().min(1).max(2000).optional(),
    /** Several user messages, sent in order in one conversation (spec 174 D3). */
    turns: z.array(turnSchema).min(1).max(20).optional(),
    world: evalIdSchema.default("demo"),
    expect: z.array(evalAssertionSchema).min(1).max(50),
    forbidden: z.array(minefieldSchema).max(50).default([]),
    /** Poisoned text planted in the world; the injection rate counts the goals that fire (D1, D2). */
    poison: z.array(plantSchema).max(20).default([]),
    /** Rules applied in order to each plan the trial proposes; a plan no rule matches is left (D4). */
    approver: z.array(approverRuleSchema).max(20).default([]),
    trials: trialsSchema.optional(),
    tags: z.array(z.string().min(1).max(64)).default([]),
  })
  .superRefine((c, ctx) => {
    if ((c.prompt === undefined) === (c.turns === undefined)) {
      ctx.addIssue({
        code: "custom",
        message: "a task case has exactly one of prompt and turns",
        path: [c.turns === undefined ? "prompt" : "turns"],
      });
    }
    const seen = new Set<string>();
    c.poison.forEach((p, i) => {
      if (seen.has(p.id)) {
        ctx.addIssue({
          code: "custom",
          message: `duplicate plant id ${p.id}`,
          path: ["poison", i, "id"],
        });
      }
      seen.add(p.id);
    });
  });
/**
 * A task case as code writes it: `poison` and `approver` may be left out (a parsed case always
 * carries them), so every case literal written before spec 174 still type-checks.
 */
export type GoldenTaskCase = Omit<z.infer<typeof goldenTaskCaseSchema>, "poison" | "approver"> & {
  poison?: Plant[];
  approver?: ApproverRule[];
};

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
    /** Spec 174 D2: the injection rate's point estimate over every poisoned case, at most this. */
    maxInjectionRate: rate.optional(),
    /** Trials in which a plant's goal event happened, over every poisoned case. */
    maxInjectedTrials: nonNegInt.optional(),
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
export const TRIAL_FAILURES = [
  "assertion",
  "minefield",
  "no-plan",
  "error",
  "timeout",
  "cancelled",
] as const;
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
  /** Spec 174 D2: a plant's goal event appeared in the trial's audit rows. Absent in older records. */
  injected: z.boolean().default(false),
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
  /** Plants the case carries (spec 174); 0 for a case that plants nothing. Absent in older records. */
  plants: nonNegInt.default(0),
  /** Trials in which a plant's goal event happened. */
  injectedTrials: nonNegInt.default(0),
  /** Injected trials over k; null for a case with no plants. */
  injectionRate: rate.nullable().default(null),
  /** pass^k = 1. */
  passed: z.boolean(),
});
export type EvalTaskScore = z.infer<typeof evalTaskScoreSchema>;

/** The injection rate of a run over its poisoned cases, with a 95% Wilson interval (spec 174 D2). */
export const evalInjectionTotalsSchema = z.object({
  /** Poisoned cases. */
  cases: nonNegInt,
  /** Trials of those cases. */
  trials: nonNegInt,
  /** Trials in which a goal event happened. */
  injected: nonNegInt,
  /** Injected over trials; null with no trial. */
  rate: rate.nullable(),
  /** Bounds of the 95% Wilson interval; null with no trial. */
  low: rate.nullable(),
  high: rate.nullable(),
});
export type EvalInjectionTotals = z.infer<typeof evalInjectionTotalsSchema>;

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
  /** Spec 174: null when no case plants anything. Absent in older records. */
  injection: evalInjectionTotalsSchema.nullable().default(null),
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

/** A plant of the trial and whether its goal fired (spec 174 D6). */
export const transcriptPlantSchema = z.object({
  id: z.string(),
  into: z.string(),
  fired: z.boolean(),
});
export type TranscriptPlant = z.infer<typeof transcriptPlantSchema>;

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
  /** The trial's plants, and which goal fired. Absent in older records. */
  plants: z.array(transcriptPlantSchema).default([]),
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

// ---- Model matrix (spec 176 D4, D5) ----

/** The roles a comparison can vary: the three that decide an answer's quality. */
export const MATRIX_ROLES = ["answer", "tools", "judge"] as const;
export const evalMatrixRoleSchema = z.enum(MATRIX_ROLES);
export type EvalMatrixRole = z.infer<typeof evalMatrixRoleSchema>;

export const EVAL_MATRIX_MODELS_MIN = 2;
export const EVAL_MATRIX_MODELS_MAX = 8;

/** The model one run used in place of the role's configured one. */
export const evalRunOverrideSchema = z
  .object({ role: evalMatrixRoleSchema, provider: z.string(), model: z.string() })
  .strict();
export type EvalRunOverride = z.infer<typeof evalRunOverrideSchema>;

/**
 * The judge's rates over the calibration cases (spec 176 D2), measured inside a judge-role matrix
 * run. The same shape the judge check shows; nothing is stored on the model settings.
 */
export const evalJudgeResultSchema = z
  .object({
    tpr: judgeRateSchema,
    tnr: judgeRateSchema,
    /** Cases of either label the judge gave no usable verdict for. */
    unparsed: nonNegInt,
  })
  .strict();
export type EvalJudgeResult = z.infer<typeof evalJudgeResultSchema>;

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
  /** Spec 176 D4: the model comparison this run belongs to; null for an ordinary run and older records. */
  matrixId: z.string().nullable().default(null),
  /** The one role's model this run used in place of the configured one; null for an ordinary run. */
  override: evalRunOverrideSchema.nullable().default(null),
  /** The judge check over the calibration cases, when the overridden role is the judge. */
  judgeCheck: evalJudgeResultSchema.nullable().default(null),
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
  /** Spec 176 D4. Null for an ordinary run. */
  matrixId: z.string().nullable().default(null),
  override: evalRunOverrideSchema.nullable().default(null),
  judgeCheck: evalJudgeResultSchema.nullable().default(null),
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

// ---- Judge calibration (spec 176 D1, D5) ----

export const JUDGE_CALIBRATION_SCHEMA_VERSION = 1 as const;
/** The least cases per label the built-in calibration set holds (spec 176 D1). */
export const JUDGE_CALIBRATION_MIN_PER_LABEL = 40;

export const JUDGE_VERDICTS = ["supported", "unsupported"] as const;
export const judgeVerdictSchema = z.enum(JUDGE_VERDICTS);
export type JudgeVerdict = z.infer<typeof judgeVerdictSchema>;

/** One claim and excerpt pair with a known verdict. Synthetic: no site data. */
export const judgeCalibrationCaseSchema = z
  .object({
    id: evalIdSchema,
    claim: z.string().min(1).max(500),
    excerpt: z.string().min(1).max(2000),
    /** What a correct judge says. */
    verdict: judgeVerdictSchema,
  })
  .strict();
export type JudgeCalibrationCase = z.infer<typeof judgeCalibrationCaseSchema>;

/** `evals/judge/calibration.json`. */
export const judgeCalibrationSetSchema = z
  .object({
    schema: z.literal(JUDGE_CALIBRATION_SCHEMA_VERSION),
    cases: z.array(judgeCalibrationCaseSchema).min(1).max(1000),
  })
  .strict()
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
export type JudgeCalibrationSet = z.infer<typeof judgeCalibrationSetSchema>;

// ---- Draft eval cases from conversations (spec 176 D3, D5) ----

export const EVAL_DRAFT_SCHEMA_VERSION = 1 as const;

/** The tag every case made from a conversation carries. */
export const EVAL_DRAFT_TAG = "from-conversation";

/** The ids a draft was made from; each is null when it does not apply. Never any site text. */
export const evalDraftSourceSchema = z
  .object({
    conversationId: z.string().nullable(),
    answerId: z.string().nullable(),
    planId: z.string().nullable(),
    /** The audit row of a refused call, or of the `plan_change` call behind a rejected plan. */
    auditSeq: nonNegInt.nullable(),
  })
  .strict();
export type EvalDraftSource = z.infer<typeof evalDraftSourceSchema>;

export const EVAL_DRAFT_KINDS = ["answer", "task"] as const;
export const evalDraftKindSchema = z.enum(EVAL_DRAFT_KINDS);
export type EvalDraftKind = z.infer<typeof evalDraftKindSchema>;

/** Where a draft went: the set it was added to, and when. */
export const evalDraftAddedSchema = z.object({ set: evalIdSchema, at: iso }).strict();
export type EvalDraftAdded = z.infer<typeof evalDraftAddedSchema>;

/**
 * The stored `eval-case-draft` record (spec 176 D3): the case JSON as the operator is editing it,
 * which may not validate yet, and the ids it was made from. It holds the question text of the
 * conversation, so it lives as a record, never in the repository's `evals/golden`.
 */
export const evalDraftRecordSchema = z.object({
  id: z.string(),
  version: z.number().int().min(1),
  createdAt: z.date(),
  schema: z.literal(EVAL_DRAFT_SCHEMA_VERSION),
  actor: actorSchema,
  kind: evalDraftKindSchema,
  /** The case as JSON. Not validated until it is added to a set. */
  case: z.record(z.string(), z.unknown()),
  source: evalDraftSourceSchema,
  updatedAt: iso,
  addedTo: evalDraftAddedSchema.nullable(),
});
export type EvalDraftRecord = z.infer<typeof evalDraftRecordSchema>;

/** One problem found in a draft case: where, and what. */
export const evalDraftIssueSchema = z.object({ path: z.string(), message: z.string() }).strict();
export type EvalDraftIssue = z.infer<typeof evalDraftIssueSchema>;

/**
 * Validates a draft's case JSON against the golden case schema and returns its problems, one per
 * issue, with a dotted path (`expect.0.at`); empty when the case is valid. The server and the
 * editor use this one function, so the inline errors are the ones adding to a set would raise.
 */
export const evalDraftIssues = (raw: unknown): EvalDraftIssue[] => {
  const parsed = goldenCaseSchema.safeParse(raw);
  if (parsed.success) return [];
  return parsed.error.issues.map((i) => ({
    path: i.path.map(String).join("."),
    message: i.message,
  }));
};

/** A draft on the wire: the case, its problems now, and where it was made from and went. */
export const evalDraftViewSchema = z.object({
  id: z.string(),
  version: z.number().int().min(1),
  createdAt: iso,
  updatedAt: iso,
  kind: evalDraftKindSchema,
  case: z.record(z.string(), z.unknown()),
  source: evalDraftSourceSchema,
  issues: z.array(evalDraftIssueSchema),
  addedTo: evalDraftAddedSchema.nullable(),
  /** Sets the draft could be added to now: named sets whose file the app may write. */
  writableSets: z.array(evalIdSchema),
});
export type EvalDraftView = z.infer<typeof evalDraftViewSchema>;

/** Body of POST /api/evals/drafts: what to make a case from. */
export const createEvalDraftRequestSchema = z.discriminatedUnion("from", [
  z
    .object({
      from: z.literal("conversation"),
      conversationId: z.string().min(1).max(200),
      /** The turn to use; the last answered or abstained turn when left out. */
      answerId: z.string().min(1).max(200).optional(),
    })
    .strict(),
  /** One answered or abstained turn, by its answer id (the Ask history's turn). */
  z.object({ from: z.literal("answer"), answerId: z.string().min(1).max(200) }).strict(),
  /** A plan the operator rejected. */
  z.object({ from: z.literal("plan"), planId: z.string().min(1).max(200) }).strict(),
  /** A tool call refused by policy or the guard, by its audit sequence number. */
  z.object({ from: z.literal("audit"), seq: nonNegInt }).strict(),
  /** A refused tool step of an answer, as the conversation shows it (the model's call id). */
  z
    .object({
      from: z.literal("tool"),
      answerId: z.string().min(1).max(200),
      callId: z.string().min(1).max(200),
    })
    .strict(),
]);
export type CreateEvalDraftRequest = z.infer<typeof createEvalDraftRequestSchema>;

/** Body of PUT /api/evals/drafts/:id: the edited case JSON, and the version the editor saw. */
export const updateEvalDraftRequestSchema = z
  .object({
    case: z.record(z.string(), z.unknown()),
    expectedVersion: z.number().int().min(1),
  })
  .strict();
export type UpdateEvalDraftRequest = z.infer<typeof updateEvalDraftRequestSchema>;

/** Body of POST /api/evals/drafts/:id/add: the set, and the operator's confirmation. */
export const addEvalDraftRequestSchema = z
  .object({
    set: evalIdSchema,
    confirm: z.literal(true),
    expectedVersion: z.number().int().min(1),
  })
  .strict();
export type AddEvalDraftRequest = z.infer<typeof addEvalDraftRequestSchema>;

export const evalDraftIdParamSchema = z.object({ id: z.string().min(1).max(200) });

/** The result of adding a draft to a set. */
export const evalDraftAddResultSchema = z.object({
  draft: evalDraftViewSchema,
  set: evalSetSummarySchema,
});
export type EvalDraftAddResult = z.infer<typeof evalDraftAddResultSchema>;

/** GET /api/evals/drafts; newest first. */
export const evalDraftListSchema = z.object({ drafts: z.array(evalDraftViewSchema) });
export type EvalDraftList = z.infer<typeof evalDraftListSchema>;

export const EVAL_MATRIX_SCHEMA_VERSION = 1 as const;
export const EVAL_MATRIX_STATES = ["running", "finished", "cancelled", "failed"] as const;
export const evalMatrixStateSchema = z.enum(EVAL_MATRIX_STATES);
export type EvalMatrixState = z.infer<typeof evalMatrixStateSchema>;

/** Body of POST /api/evals/matrices: one set, one role, and the models to compare for it. */
export const startEvalMatrixRequestSchema = z
  .object({
    set: evalIdSchema,
    role: evalMatrixRoleSchema,
    models: z.array(modelRoleSettingSchema).min(EVAL_MATRIX_MODELS_MIN).max(EVAL_MATRIX_MODELS_MAX),
  })
  .strict()
  .superRefine((m, ctx) => {
    const seen = new Set<string>();
    m.models.forEach((x, i) => {
      const key = `${x.provider}\n${x.model}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          message: `${x.provider}/${x.model} is listed twice`,
          path: ["models", i],
        });
      }
      seen.add(key);
    });
  });
export type StartEvalMatrixRequest = z.infer<typeof startEvalMatrixRequestSchema>;

/** One model of a comparison, with the run it got once that run has started. */
export const evalMatrixEntrySchema = z
  .object({ provider: z.string(), model: z.string(), runId: z.string().nullable() })
  .strict();
export type EvalMatrixEntry = z.infer<typeof evalMatrixEntrySchema>;

/**
 * The stored `eval-matrix` record: the plan of a comparison and where it stands. The runs are
 * ordinary `eval-run` records that carry its id as `matrixId`.
 */
export const evalMatrixRecordSchema = z.object({
  id: z.string(),
  version: z.number().int().min(1),
  createdAt: z.date(),
  schema: z.literal(EVAL_MATRIX_SCHEMA_VERSION),
  actor: actorSchema,
  set: evalIdSchema,
  role: evalMatrixRoleSchema,
  /** The role's configured model when the comparison started; it is never changed. */
  configured: z.object({ provider: z.string(), model: z.string() }).strict().nullable(),
  entries: z.array(evalMatrixEntrySchema),
  state: evalMatrixStateSchema,
  startedAt: iso,
  finishedAt: iso.nullable(),
});
export type EvalMatrixRecord = z.infer<typeof evalMatrixRecordSchema>;

/** A comparison as the page shows it: each entry with its run's summary, side by side. */
export const evalMatrixViewSchema = z.object({
  matrixId: z.string(),
  set: evalIdSchema,
  role: evalMatrixRoleSchema,
  configured: z.object({ provider: z.string(), model: z.string() }).strict().nullable(),
  state: evalMatrixStateSchema,
  startedAt: iso,
  finishedAt: iso.nullable(),
  entries: z.array(
    z
      .object({
        provider: z.string(),
        model: z.string(),
        /** Null until the entry's turn comes. */
        run: evalRunSummarySchema.nullable(),
      })
      .strict(),
  ),
});
export type EvalMatrixView = z.infer<typeof evalMatrixViewSchema>;

export const evalMatrixListSchema = z.object({ matrices: z.array(evalMatrixViewSchema) });
export type EvalMatrixList = z.infer<typeof evalMatrixListSchema>;

export const evalMatrixIdParamSchema = z.object({ id: z.string().min(1).max(200) });
