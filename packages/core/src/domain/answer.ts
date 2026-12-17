// Conversation and answer records, schema version 1 (specs/007-cited-qa/data-model.md).
//
// Like plan records, every timestamp except createdAt is an ISO string: record stores revive
// only createdAt as a Date.
import {
  ABSTAIN_REASONS,
  type AbstainReason,
  ANSWER_STATES,
  type AnswerState,
  actorSchema,
  assistProfileIdSchema,
  CONFIRMATION_STATES,
  confirmationEntrySchema,
  confirmationRecordRowSchema,
  diffPayloadSchema,
  disagreementSchema,
  displayPartSchema,
  LEVEL3_REASONS,
  LEVEL3_STATES,
  LEVEL3_VERDICTS,
  type Level3Reason,
  type Level3State,
  type Level3Verdict,
  provenanceSchema,
  sourceRefSchema,
  taintRecordSchema,
  toolStepViewSchema,
} from "@infra-plane/contracts";
import { z } from "zod";

export const ANSWER_SCHEMA_VERSION = 1 as const;

export {
  ABSTAIN_REASONS,
  type AbstainReason,
  ANSWER_STATES,
  type AnswerState,
  LEVEL3_REASONS,
  LEVEL3_STATES,
  LEVEL3_VERDICTS,
  type Level3Reason,
  type Level3State,
  type Level3Verdict,
};

const iso = z.iso.datetime({ offset: true });
const nonNegInt = z.number().int().min(0);

export { actorSchema, sourceRefSchema };

/** `S<n>` with n >= 1. */
export const handleSchema = z.string().regex(/^S[1-9]\d*$/);

export const conversationRecordSchema = z.object({
  id: z.string(),
  version: z.number().int().min(1),
  createdAt: z.date(),
  actorKey: z.string(),
  actor: actorSchema,
  lastTurn: nonNegInt,
  lastHandle: nonNegInt,
  runningAnswerId: z.string().nullable(),
  /** Truncated to 200 characters. */
  firstQuestion: z.string().max(200),
  lastTurnAt: iso,
  /**
   * `eval` marks a conversation an answer-quality run started (spec 068). Review lists skip it, so
   * eval questions never show in Ask history. Absent on every ordinary conversation.
   */
  tag: z.literal("eval").optional(),
});
export type ConversationRecord = z.infer<typeof conversationRecordSchema>;

export const handleEntrySchema = z.object({
  handle: handleSchema,
  source: z.string(),
  itemId: z.string(),
  ref: sourceRefSchema,
  updatedAt: iso,
  kind: z.enum(["document", "live"]),
  title: z.string(),
  /** Kept only when cited in this turn or an earlier one (FR-010, FR-028). */
  chunkText: z.string().nullable(),
  /** True when first supplied in an earlier turn. */
  carried: z.boolean(),
});
export type HandleEntry = z.infer<typeof handleEntrySchema>;

export const citationEntrySchema = z.object({
  handle: handleSchema,
  level1: z.literal("pass"),
  level2: z.enum(["pass", "fail", "n/a"]),
  level3: z.enum(LEVEL3_VERDICTS),
  /** Why level 3 ended not-verified; null otherwise. Records written before this field read as null. */
  level3Reason: z.enum(LEVEL3_REASONS).nullable().default(null),
});
export type CitationEntry = z.infer<typeof citationEntrySchema>;

export const sentenceEntrySchema = z.object({
  index: nonNegInt,
  /** Valid `[Sn]` markers kept. */
  text: z.string(),
  uncited: z.boolean(),
  /** Count of level-1 failures. */
  droppedMarkers: nonNegInt,
  citations: z.array(citationEntrySchema),
  /** A section label that makes no claim (spec 016). Records written before this read as false. */
  heading: z.boolean().default(false),
  /** Where the sentence stands on its sources (spec 069). Records written before this read as null. */
  provenance: provenanceSchema.nullable().default(null),
  /** Two sources the model marked as disagreeing (spec 069); absent on most sentences. */
  disagreement: disagreementSchema.optional(),
});
export type SentenceEntry = z.infer<typeof sentenceEntrySchema>;

/**
 * A tool step as stored (spec 039): the step view plus the redacted structured result, server-only
 * (never in a view or stream part; `resultCut` when it was trimmed to the cap) and its as-of time.
 */
export const toolCallRecordSchema = toolStepViewSchema.extend({
  result: z.unknown().optional(),
  resultCut: z.boolean().optional(),
  asOf: iso.optional(),
});
export type ToolCallRecord = z.infer<typeof toolCallRecordSchema>;

/**
 * A record write the assistant asked for (spec 040): the operation and its input as the model
 * sent them, what the operation's own preview says it touches, and where the confirmation stands.
 * Server-side; the view drops `input` and `undo`.
 */
export const confirmationRecordSchema = z.object({
  id: z.string(),
  /** The step (call id) that asked. */
  callId: z.string(),
  operation: z.string(),
  input: z.unknown(),
  summary: z.string(),
  records: z.array(confirmationRecordRowSchema),
  reasonRequired: z.boolean(),
  state: z.enum(CONFIRMATION_STATES),
  requestedAt: iso,
  /** `requestedAt` plus 15 minutes. */
  expiresAt: iso,
  reason: z.string().nullable(),
  settledAt: iso.nullable(),
  /** The inverse to run on Undo, resolved when the write was made. */
  undo: z.object({ operation: z.string(), input: z.unknown() }).optional(),
  message: z.string().optional(),
  /** "run" when the operation starts an agent run (spec 053 D3). */
  mark: z.literal("run").optional(),
  /** Where the confirmed write's result lives (spec 053: the new run's page). */
  link: z.object({ href: z.string(), label: z.string() }).optional(),
  /** The exact entry a knowledge capture writes (spec 072). Records written before it have none. */
  entry: confirmationEntrySchema.optional(),
  /** Undo is refused after this time (spec 072); absent: no limit. */
  undoUntil: iso.optional(),
  /** The file change of a runbook change, as a `diff` block payload (spec 072). */
  diff: diffPayloadSchema.optional(),
  /** A line shown after the summary (spec 072). */
  note: z.string().optional(),
});
export type ConfirmationRecord = z.infer<typeof confirmationRecordSchema>;

/**
 * The newest freshness check of one cited handle (spec 084 D1). Stored when a check runs (the
 * answer's citations are checked as an operator opens them), so the Retrieval tab can count stale
 * and gone citations; absent until a check has run. `reason` is why the current version was not
 * known (`gone` is a citation of an item the source no longer has), null when it was.
 */
export const citationCheckSchema = z.object({
  handle: handleSchema,
  state: z.enum(["fresh", "stale", "unknown", "as-of"]),
  reason: z.enum(["unsupported", "gone", "unreachable"]).nullable(),
  checkedAt: iso,
});
export type CitationCheck = z.infer<typeof citationCheckSchema>;

export const answerRecordSchema = z.object({
  id: z.string(),
  version: z.number().int().min(1),
  createdAt: z.date(),
  schema: z.literal(ANSWER_SCHEMA_VERSION),
  conversationId: z.string(),
  turn: z.number().int().min(1),
  actorKey: z.string(),
  actor: actorSchema,
  question: z.string(),
  state: z.enum(ANSWER_STATES),
  sources: z.object({
    routed: z.array(z.string()),
    timedOut: z.array(z.string()),
    failed: z.array(z.string()),
  }),
  handles: z.array(handleEntrySchema),
  sentences: z.array(sentenceEntrySchema),
  /** True when a late abstention withdrew released sentences (R6). */
  retracted: z.boolean(),
  abstainReason: z.enum(ABSTAIN_REASONS).nullable(),
  level3: z.enum(LEVEL3_STATES),
  /** When level 3 ended. */
  finishedAt: iso.nullable(),
  /**
   * True when the model stopped at the answer length limit (FR-033). Records written before
   * this field existed read as false.
   */
  cutOff: z.boolean().default(false),
  /**
   * Items the turn's chunk budget left out: one entry per item, in rank order, listed even when
   * some of its chunks were added (spec 021). Records written before this field read as [].
   */
  budgetSkipped: z
    .array(z.object({ source: z.string(), itemId: z.string(), kind: z.enum(["document", "live"]) }))
    .default([]),
  /**
   * The turn's tool calls (spec 038). Absent on records written before it and on turns with none.
   */
  toolCalls: z.array(toolCallRecordSchema).optional(),
  /** Display blocks the turn showed (spec 039): payloads built from stored results, never raw ones. */
  displays: z.array(displayPartSchema).optional(),
  /** The record write the assistant asked for this turn (spec 040); absent on turns with none. */
  confirmation: confirmationRecordSchema.optional(),
  /** The view the question was asked on (spec 042); absent on records from before it. */
  profileId: assistProfileIdSchema.optional(),
  /** The ids the view sent, as validated; absent on records from before it. */
  context: z.record(z.string(), z.unknown()).optional(),
  /** The newest freshness check of each cited handle (spec 084); absent until one ran. */
  freshness: z.array(citationCheckSchema).optional(),
  /** Set when the guard tainted the turn (spec 173 D7): the reasons, never lowered; absent otherwise. */
  guard: taintRecordSchema.optional(),
});
export type AnswerRecord = z.infer<typeof answerRecordSchema>;

const idOf = (raw: unknown): string => {
  if (typeof raw === "object" && raw !== null && "id" in raw && typeof raw.id === "string") {
    return raw.id;
  }
  return "(no id)";
};

/**
 * Parses a stored answer record, applying the schema's defaults (spec 018, FR-002). Throws an
 * error that names the record id when the record fails the schema.
 */
export const parseAnswerRecord = (raw: unknown): AnswerRecord => {
  const parsed = answerRecordSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("; ");
  throw new Error(`answer record ${idOf(raw)} failed its schema: ${issues}`);
};

export const FIRST_QUESTION_MAX = 200;
export const truncateQuestion = (q: string): string => q.slice(0, FIRST_QUESTION_MAX);

export const isHandle = (v: string): boolean => handleSchema.safeParse(v).success;
/** The number part of a handle: `S12` gives 12. */
export const handleNumber = (handle: string): number => Number(handle.slice(1));
