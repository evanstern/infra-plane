// Conversation and answer records, schema version 1 (specs/007-cited-qa/data-model.md).
//
// Like plan records, every timestamp except createdAt is an ISO string: record stores revive
// only createdAt as a Date.
import { z } from "zod";

export const ANSWER_SCHEMA_VERSION = 1 as const;

export const ANSWER_STATES = [
  "streaming",
  "answered",
  "abstained",
  "model-unavailable",
  "failed",
] as const;
export const ABSTAIN_REASONS = [
  "no-hits",
  "no-support",
  "all-citations-failed",
  "uncited",
  "sources-down",
] as const;
export const LEVEL3_STATES = ["pending", "running", "finished", "deadline"] as const;
export const LEVEL3_VERDICTS = ["checking", "supported", "unsupported", "not-verified"] as const;

export type AnswerState = (typeof ANSWER_STATES)[number];
export type AbstainReason = (typeof ABSTAIN_REASONS)[number];
export type Level3State = (typeof LEVEL3_STATES)[number];
export type Level3Verdict = (typeof LEVEL3_VERDICTS)[number];

const iso = z.iso.datetime({ offset: true });
const nonNegInt = z.number().int().min(0);

export const actorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("operator"), subject: z.string(), issuer: z.string() }),
  z.object({ kind: z.literal("agent"), keyId: z.string() }),
  z.object({ kind: z.literal("anonymous") }),
  z.object({ kind: z.literal("system") }),
]);

export const sourceRefSchema = z.object({
  locator: z.string(),
  version: z.string(),
  url: z.string().nullable(),
});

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

/** Why a citation ended level 3 as `not-verified` (spec 011). */
export const LEVEL3_REASONS = [
  "parse",
  "call-failed",
  "deadline",
  "missing-chunk",
  "stopped",
  "interrupted",
] as const;
export type Level3Reason = (typeof LEVEL3_REASONS)[number];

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
});
export type SentenceEntry = z.infer<typeof sentenceEntrySchema>;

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
