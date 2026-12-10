// Cited Q&A on the wire (specs/007-cited-qa/contracts/qa-surfaces.md): the enums, the citation and
// sentence views, the stream events, and the review and freshness bodies.
import { z } from "zod";
import { actorSchema } from "./actor.js";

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
/** Why a citation ended level 3 as `not-verified` (spec 011). */
export const LEVEL3_REASONS = [
  "parse",
  "call-failed",
  "deadline",
  "missing-chunk",
  "stopped",
  "interrupted",
] as const;

export const answerStateSchema = z.enum(ANSWER_STATES);
export const abstainReasonSchema = z.enum(ABSTAIN_REASONS);
export const level3StateSchema = z.enum(LEVEL3_STATES);
export const level3VerdictSchema = z.enum(LEVEL3_VERDICTS);
export const level3ReasonSchema = z.enum(LEVEL3_REASONS);

export type AnswerState = z.infer<typeof answerStateSchema>;
export type AbstainReason = z.infer<typeof abstainReasonSchema>;
export type Level3State = z.infer<typeof level3StateSchema>;
export type Level3Verdict = z.infer<typeof level3VerdictSchema>;
export type Level3Reason = z.infer<typeof level3ReasonSchema>;

export const sourceRefSchema = z.object({
  locator: z.string(),
  version: z.string(),
  url: z.string().nullable(),
});
export type SourceRef = z.infer<typeof sourceRefSchema>;

export const citationViewSchema = z.object({
  handle: z.string(),
  source: z.string(),
  title: z.string(),
  snippet: z.string(),
  ref: sourceRefSchema,
  updatedAt: z.string(),
  kind: z.enum(["document", "live"]),
  level1: z.literal("pass"),
  level2: z.enum(["pass", "fail", "n/a"]),
  level3: level3VerdictSchema,
  /** Null unless level 3 ended not verified. */
  level3Reason: level3ReasonSchema.nullable(),
});
export type CitationView = z.infer<typeof citationViewSchema>;

export const sentenceViewSchema = z.object({
  index: z.number(),
  text: z.string(),
  citations: z.array(citationViewSchema),
  uncited: z.boolean(),
  /** True for a section label; it makes no claim and carries no citations (spec 016). */
  heading: z.boolean(),
});
export type SentenceView = z.infer<typeof sentenceViewSchema>;

/** The codes the stream's `error` event carries; both are registry codes. */
export const streamErrorCodeSchema = z.enum(["model-unavailable", "internal"]);
export type StreamErrorCode = z.infer<typeof streamErrorCodeSchema>;

export const turnEventDataSchema = z.object({
  answerId: z.string(),
  conversationId: z.string(),
  turn: z.number(),
});
export const sourcesEventDataSchema = z.object({
  searched: z.array(z.string()),
  timedOut: z.array(z.string()),
  failed: z.array(z.string()),
});
export const abstainEventDataSchema = z.object({
  reason: abstainReasonSchema,
  searched: z.array(z.string()),
  retract: z.boolean(),
});
export const errorEventDataSchema = z.object({
  code: streamErrorCodeSchema,
  message: z.string(),
});
export const verdictEventDataSchema = z.object({
  handle: z.string(),
  sentenceIndex: z.number(),
  level3: level3VerdictSchema.exclude(["checking"]),
  reason: level3ReasonSchema.nullable(),
});
export const doneEventDataSchema = z.object({
  answerId: z.string(),
  cutOff: z.boolean(),
});

/** One frame of `POST /api/qa/turns`: the SSE event name as `type`, its JSON payload as `data`. */
export const qaStreamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("turn"), data: turnEventDataSchema }),
  z.object({ type: z.literal("sources"), data: sourcesEventDataSchema }),
  z.object({ type: z.literal("sentence"), data: sentenceViewSchema }),
  z.object({ type: z.literal("abstain"), data: abstainEventDataSchema }),
  z.object({ type: z.literal("error"), data: errorEventDataSchema }),
  z.object({ type: z.literal("verdict"), data: verdictEventDataSchema }),
  z.object({ type: z.literal("done"), data: doneEventDataSchema }),
]);
export type QaStreamEvent = z.infer<typeof qaStreamEventSchema>;
export type QaStreamEventType = QaStreamEvent["type"];
export const QA_STREAM_EVENT_TYPES: readonly QaStreamEventType[] = [
  "turn",
  "sources",
  "sentence",
  "abstain",
  "error",
  "verdict",
  "done",
];

// ---- Review: GET /api/qa/conversations, GET /api/qa/conversations/:id ----

export const conversationSummarySchema = z.object({
  conversationId: z.string(),
  actor: actorSchema,
  /** ISO time the first turn was claimed. */
  started: z.string(),
  lastTurnAt: z.string(),
  turnCount: z.number(),
  firstQuestion: z.string(),
  /** True while a turn streams. */
  running: z.boolean(),
});
export type ConversationSummary = z.infer<typeof conversationSummarySchema>;

export const answerViewSchema = z.object({
  answerId: z.string(),
  conversationId: z.string(),
  turn: z.number(),
  actor: actorSchema,
  asked: z.string(),
  question: z.string(),
  state: answerStateSchema,
  sources: sourcesEventDataSchema,
  /** Empty for a retracted or abstained turn. */
  sentences: z.array(sentenceViewSchema),
  retracted: z.boolean(),
  /** Set when the turn abstained, early or late. */
  abstain: z.object({ reason: abstainReasonSchema, searched: z.array(z.string()) }).nullable(),
  level3: level3StateSchema,
  finishedAt: z.string().nullable(),
  cutOff: z.boolean(),
});
export type AnswerView = z.infer<typeof answerViewSchema>;

export const conversationViewSchema = conversationSummarySchema.extend({
  turns: z.array(answerViewSchema),
});
export type ConversationView = z.infer<typeof conversationViewSchema>;

export const conversationPageSchema = z.object({
  items: z.array(conversationSummarySchema),
  nextCursor: z.string().nullable(),
});
export type ConversationPage = z.infer<typeof conversationPageSchema>;

// ---- Freshness: GET /api/qa/answers/:id/freshness ----

export const currentVersionSchema = z.discriminatedUnion("known", [
  z.object({ known: z.literal(true), version: z.string() }),
  z.object({ known: z.literal(false), reason: z.enum(["unsupported", "gone", "unreachable"]) }),
]);
export type CurrentVersionView = z.infer<typeof currentVersionSchema>;

export const freshnessStateSchema = z.enum(["fresh", "stale", "unknown", "as-of"]);
export type FreshnessState = z.infer<typeof freshnessStateSchema>;

export const freshnessEntrySchema = z.object({
  handle: z.string(),
  source: z.string(),
  /** fresh, stale, unknown (version unknown) or as-of (a live item). */
  state: freshnessStateSchema,
  /** The version at citation time. */
  cited: z.string(),
  current: currentVersionSchema,
  /** "as-indexed": versions lag the engine's own indexing. Null: source not configured. */
  versionBasis: z.enum(["exact", "as-indexed", "live"]).nullable(),
});
export type FreshnessEntry = z.infer<typeof freshnessEntrySchema>;

export const freshnessResponseSchema = z.array(freshnessEntrySchema);

// ---- Requests -------------------------------------------------------------------------------

/** POST /api/qa/turns and the ask_question tool. The service checks the question's length. */
export const askRequestSchema = z.object({
  question: z.string(),
  conversationId: z.string().nullish(),
});
export type AskRequest = z.infer<typeof askRequestSchema>;

/** `:id` of /api/qa/answers/:id/freshness and /api/qa/conversations/:id. */
export const qaIdParamSchema = z.object({ id: z.string().min(1) });

/** GET /api/qa/conversations and the list_conversations tool. */
export const listConversationsQuerySchema = z.object({ cursor: z.string().optional() });
export type ListConversationsQuery = z.infer<typeof listConversationsQuerySchema>;
