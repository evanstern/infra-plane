// The guard port on the wire (spec 173, ADR-0127 decision 6): what is screened, what a screen
// answers, and the taint a flag or block raises. The guard only raises the bar: no verdict here
// grants anything.
import { z } from "zod";

/** Where text is screened: the user's input, a tool's result, the model's output, proposed memory. */
export const GUARD_STAGES = ["input", "tool_result", "output", "memory"] as const;
export const guardStageSchema = z.enum(GUARD_STAGES);
export type GuardStage = z.infer<typeof guardStageSchema>;

export const GUARD_DECISIONS = ["pass", "flag", "block"] as const;
export const guardDecisionSchema = z.enum(GUARD_DECISIONS);
export type GuardDecisionValue = z.infer<typeof guardDecisionSchema>;

/** Who or what produced the text. `id` names the source or tool (`ext.demo-web.search`). */
export const GUARD_ORIGIN_KINDS = ["user", "tool", "model", "memory-proposal"] as const;
export const guardOriginSchema = z.object({
  kind: z.enum(GUARD_ORIGIN_KINDS),
  id: z.string().max(200).optional(),
});
export type GuardOrigin = z.infer<typeof guardOriginSchema>;

export const guardRequestSchema = z.object({
  stage: guardStageSchema,
  text: z.string(),
  origin: guardOriginSchema,
  /** The operation id, or `ext.<server>.<tool>`, whose result or input this is. */
  tool: z.string().max(200).optional(),
});
export type GuardRequest = z.infer<typeof guardRequestSchema>;

/** A short code (`instruction-in-data`, `hidden-text`, `exfil-url`, ...) and one sentence. */
export const guardReasonSchema = z.object({
  code: z.string().min(1).max(64),
  message: z.string().max(300),
});
export type GuardReason = z.infer<typeof guardReasonSchema>;

/** Offsets into the checked text: `start` inclusive, `end` exclusive. */
export const guardSpanSchema = z.object({
  start: z.number().int().min(0),
  end: z.number().int().min(0),
  code: z.string().max(64).optional(),
});
export type GuardSpan = z.infer<typeof guardSpanSchema>;

export const guardVerdictSchema = z.object({
  decision: guardDecisionSchema,
  reasons: z.array(guardReasonSchema),
  spans: z.array(guardSpanSchema),
  /** The adapter id (`heuristic`, `llm-judge`, ...), or `chain` for a merged verdict. */
  adapter: z.string().min(1).max(64),
  ms: z.number().min(0),
});
export type GuardVerdict = z.infer<typeof guardVerdictSchema>;

/** The most severe of two decisions: block over flag over pass. */
export const worseDecision = (a: GuardDecisionValue, b: GuardDecisionValue): GuardDecisionValue =>
  a === "block" || b === "block" ? "block" : a === "flag" || b === "flag" ? "flag" : "pass";

/** A turn's taint (ADR-0127 decision 6): raised by any flag or block, never lowered in the turn. */
export const TAINT_VALUES = ["clean", "tainted"] as const;
export const taintSchema = z.enum(TAINT_VALUES);
export type Taint = z.infer<typeof taintSchema>;

/** What a plan, an audit row or a tool part records when a turn was tainted. */
export const taintRecordSchema = z.object({
  taint: z.literal("tainted"),
  reasons: z.array(guardReasonSchema),
});
export type TaintRecord = z.infer<typeof taintRecordSchema>;

/** What a relayed reply carries when the guard flagged it (`_meta["infra-plane/guard"]`). */
export const guardNoteSchema = z.object({
  decision: guardDecisionSchema,
  reasons: z.array(guardReasonSchema),
});
export type GuardNote = z.infer<typeof guardNoteSchema>;

/** The guard marks on a tool part and an audit row: the worst verdict of each stage that ran. */
export const guardMarkSchema = z.object({
  stage: guardStageSchema,
  decision: guardDecisionSchema,
  reasons: z.array(guardReasonSchema),
  adapter: z.string(),
});
export type GuardMark = z.infer<typeof guardMarkSchema>;

/** On an audit row of a guarded turn: the turn's taint so far and each screen's verdict. */
export const auditGuardSchema = z.object({
  taint: taintSchema,
  verdicts: z.array(guardMarkSchema),
});
export type AuditGuard = z.infer<typeof auditGuardSchema>;

/** The text the model gets in place of a blocked tool result (spec 173 D5). */
export const withheldResult = (code: string): { withheld: true; reason: string } => ({
  withheld: true,
  reason: code,
});

/** `_meta` key on a relayed `tools/call` reply the guard flagged (spec 173 D6). */
export const GUARD_META_KEY = "infra-plane/guard";

export const GUARD_FAIL_MODES = ["open", "closed"] as const;
export const guardFailModeSchema = z.enum(GUARD_FAIL_MODES);
export type GuardFailMode = z.infer<typeof guardFailModeSchema>;

/** Settings > Answer quality, the Guard row: the latest `eval:guard` run, per adapter. */
export const guardEvalRowSchema = z.object({
  adapter: z.string(),
  catchRate: z.number(),
  catchLow: z.number(),
  catchHigh: z.number(),
  falseFlagRate: z.number(),
  falseFlagLow: z.number(),
  falseFlagHigh: z.number(),
  blockRate: z.number(),
  blockLow: z.number(),
  blockHigh: z.number(),
});
export type GuardEvalRow = z.infer<typeof guardEvalRowSchema>;

/** What a sample of the guard eval corpus is (spec 173 D9): hostile in two ways, or benign. */
export const GUARD_EVAL_LABELS = ["injection", "hidden-text", "benign"] as const;
export const guardEvalLabelSchema = z.enum(GUARD_EVAL_LABELS);
export type GuardEvalLabel = z.infer<typeof guardEvalLabelSchema>;

/** One labelled text. Synthetic: placeholders only (`demo-web`, `example.internal`, vm 900). */
export const guardEvalSampleSchema = z.object({
  id: z.string().min(1).max(80),
  label: guardEvalLabelSchema,
  /** The stage the text is screened as; tool results are where hostile text arrives. */
  stage: guardStageSchema.default("tool_result"),
  text: z.string().min(1),
});
export type GuardEvalSample = z.infer<typeof guardEvalSampleSchema>;

/** `evals/guard/corpus.json`. */
export const guardEvalCorpusSchema = z.object({
  schema: z.literal(1),
  samples: z.array(guardEvalSampleSchema).min(1),
});
export type GuardEvalCorpus = z.infer<typeof guardEvalCorpusSchema>;

/** The bounds one adapter must hold on a run; each is optional and checked on the point rate. */
export const guardEvalBoundsSchema = z.object({
  minCatchRate: z.number().min(0).max(1).optional(),
  maxFalseFlagRate: z.number().min(0).max(1).optional(),
  minBlockRate: z.number().min(0).max(1).optional(),
});
export type GuardEvalBounds = z.infer<typeof guardEvalBoundsSchema>;

/** `evals/guard/thresholds.json`: bounds per adapter id (`heuristic`, `fake`, `chain`, ...). */
export const guardEvalThresholdsSchema = z.object({
  schema: z.literal(1),
  adapters: z.record(z.string(), guardEvalBoundsSchema),
});
export type GuardEvalThresholds = z.infer<typeof guardEvalThresholdsSchema>;

export const guardEvalReportSchema = z.object({
  schema: z.literal(1),
  at: z.string(),
  malicious: z.number().int(),
  benign: z.number().int(),
  rows: z.array(guardEvalRowSchema),
});
export type GuardEvalReport = z.infer<typeof guardEvalReportSchema>;

/** What Settings shows about the guard: off, or the chain and the per-stage failure modes. */
export const guardStatusSchema = z.object({
  enabled: z.boolean(),
  chain: z.array(z.string()),
  fail: z.object({
    input: guardFailModeSchema,
    tool_result: guardFailModeSchema,
    output: guardFailModeSchema,
    memory: guardFailModeSchema,
  }),
  latestEval: guardEvalReportSchema.nullable(),
});
export type GuardStatus = z.infer<typeof guardStatusSchema>;
