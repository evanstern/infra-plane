// Cited Q&A on the wire (specs/007-cited-qa/contracts/qa-surfaces.md): the enums, the citation and
// sentence views, the stream events, and the review and freshness bodies.
import { z } from "zod";
import { actorSchema } from "./actor.js";
import {
  assistProfileIdSchema,
  assistTurnFieldsSchema,
  type UiIntentPart,
  uiIntentPartSchema,
} from "./assist.js";
import { diffPayloadSchema, displayDataPartSchema, displayPartSchema } from "./display.js";
import {
  guardNoteSchema,
  guardReasonSchema,
  type TaintRecord,
  taintRecordSchema,
} from "./guard.js";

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
  /** The guard held the user's message back, or withdrew the answer (spec 173 D5). */
  "guard-held-message",
  "guard-held-answer",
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

/** Where a claim sentence stands on its sources (spec 069, ADR-0050). */
export const PROVENANCE_VALUES = ["documented", "observed", "inferred"] as const;

export const answerStateSchema = z.enum(ANSWER_STATES);
export const provenanceSchema = z.enum(PROVENANCE_VALUES);
export type Provenance = z.infer<typeof provenanceSchema>;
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

/** Two supplied sources the model marked as disagreeing; `live` is the live side, if any (spec 069). */
export const disagreementSchema = z.object({
  a: z.string(),
  b: z.string(),
  live: z.string().nullable(),
});
export type Disagreement = z.infer<typeof disagreementSchema>;

export const sentenceViewSchema = z.object({
  index: z.number(),
  text: z.string(),
  citations: z.array(citationViewSchema),
  uncited: z.boolean(),
  /** True for a section label; it makes no claim and carries no citations (spec 016). */
  heading: z.boolean(),
  /** Null for a heading, an uncited sentence, or one whose citations are all unsupported (spec 069). */
  provenance: provenanceSchema.nullable(),
  /** Set when the model marked two sources as disagreeing (spec 069). */
  disagreement: disagreementSchema.optional(),
});
export type SentenceView = z.infer<typeof sentenceViewSchema>;

// ---- Tool steps: the chat tool loop's calls (spec 038, ADR-0023) ----

export const TOOL_STEP_STATES = ["running", "succeeded", "refused", "failed"] as const;
export const toolStepStateSchema = z.enum(TOOL_STEP_STATES);
export type ToolStepState = z.infer<typeof toolStepStateSchema>;

/** One tool call of a turn, as the stream's `data-tool` part and the answer record carry it. */
export const toolStepViewSchema = z.object({
  /** The model's call id; the stream part id, so a settled step replaces its running one. */
  callId: z.string(),
  /** The operation id, for example `get_vm`. */
  operation: z.string(),
  /** The arguments as the model sent them, after redaction. */
  arguments: z.unknown(),
  state: toolStepStateSchema,
  /** Null while running. */
  durationMs: z.number().nullable(),
  /** One line about the result or the reason it did not succeed; null while running. */
  summary: z.string().nullable(),
  /** The handle of the live chunk the result became; null when it made none. */
  handle: z.string().nullable(),
  /**
   * The step's stored result, redacted and cut at 16 KB, for the "Raw result" disclosure. Only
   * the answer view carries it, and only on a succeeded step that stored a result.
   */
  rawResult: z.string().optional(),
  /** Set when the guard flagged or held back the result (spec 173 D7): the "Flagged" mark. */
  guard: guardNoteSchema.optional(),
});
export type ToolStepView = z.infer<typeof toolStepViewSchema>;

/** The payload of the `data-tool` part; its part id is the step's `callId`. */
export const toolDataPartSchema = toolStepViewSchema;

// ---- Confirmation: a record write the assistant asked for, one confirm (spec 040, ADR-0022) ----

export const CONFIRMATION_STATES = [
  "pending",
  "confirmed",
  "cancelled",
  "undone",
  "failed",
] as const;
export const confirmationStateSchema = z.enum(CONFIRMATION_STATES);
export type ConfirmationState = z.infer<typeof confirmationStateSchema>;

/** One record a write touches: its kind, id and label, with the state it shows as a pill. */
export const confirmationRecordRowSchema = z.object({
  kind: z.string(),
  id: z.string(),
  label: z.string(),
  state: z.string().optional(),
});
export type ConfirmationRecordRow = z.infer<typeof confirmationRecordRowSchema>;

/**
 * The exact lesson or decision a capture would write (spec 072): shown on the confirmation so the
 * operator checks what lands in the knowledge store. Built from the operation's own preview.
 */
export const confirmationEntrySchema = z.object({
  type: z.enum(["lesson", "decision"]),
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
  sources: z.array(z.object({ ref: z.string(), title: z.string().optional() })),
  /** Decisions only. */
  context: z.string().optional(),
  options: z.array(z.string()).optional(),
  choice: z.string().optional(),
  reasons: z.array(z.string()).optional(),
});
export type ConfirmationEntry = z.infer<typeof confirmationEntrySchema>;

/**
 * The `data-confirmation` part and the answer view's `confirmation`. Built from the operation's
 * own preview, never from model text. `pending` past `expiresAt` reads as expired.
 */
export const confirmationViewSchema = z.object({
  id: z.string(),
  operation: z.string(),
  /** What will be written, as one question or sentence. */
  summary: z.string(),
  /** Every record the write touches. */
  records: z.array(confirmationRecordRowSchema),
  reasonRequired: z.boolean(),
  state: confirmationStateSchema,
  /** ISO time; a pending confirmation is dead after it. */
  expiresAt: z.string(),
  /** The reason the operator gave, kept in the audit entry; null until confirmed. */
  reason: z.string().nullable(),
  /** True while the operation declares an inverse and the write stands. */
  canUndo: z.boolean(),
  settledAt: z.string().nullable(),
  /** Why a `failed` confirmation failed. */
  message: z.string().optional(),
  /** Set when the write starts an agent run (spec 053): the card shows the "starts a run" mark. */
  mark: z.literal("run").optional(),
  /** Where the write's result lives, once confirmed (spec 053: the new run's page; spec 072: the pull request or the entry's URN). */
  link: z.object({ href: z.string(), label: z.string() }).optional(),
  /** Undo is offered until this ISO time (spec 072); absent: no limit. */
  undoUntil: z.string().optional(),
  /** The exact entry a knowledge capture writes (spec 072); absent on other confirmations. */
  entry: confirmationEntrySchema.optional(),
  /** The file change a runbook change makes, as a `diff` block payload (spec 072). */
  diff: diffPayloadSchema.optional(),
  /** A line shown after the summary, for example that closing the pull request is done on the forge. */
  note: z.string().optional(),
});
export type ConfirmationView = z.infer<typeof confirmationViewSchema>;

/** POST /api/qa/answers/:id/confirmations/:cid/confirm. */
export const confirmRequestSchema = z.object({ reason: z.string().max(500).optional() });
export type ConfirmRequest = z.infer<typeof confirmRequestSchema>;

/** The codes the stream's `error` event carries; both are registry codes. */
export const streamErrorCodeSchema = z.enum(["model-unavailable", "internal"]);
export type StreamErrorCode = z.infer<typeof streamErrorCodeSchema>;

export const sourcesEventDataSchema = z.object({
  searched: z.array(z.string()),
  timedOut: z.array(z.string()),
  failed: z.array(z.string()),
});
export type SourcesEventData = z.infer<typeof sourcesEventDataSchema>;
export const abstainEventDataSchema = z.object({
  reason: abstainReasonSchema,
  searched: z.array(z.string()),
  retract: z.boolean(),
  /** Why the guard held the message or answer back; set with a `guard-held-*` reason. */
  guardReasons: z.array(guardReasonSchema).optional(),
});
export type AbstainEventData = z.infer<typeof abstainEventDataSchema>;

// ---- The answer stream: AI SDK UI message stream protocol v1 (spec 028, ADR-0018) ----
// `POST /api/qa/turns` sends these chunks as SSE `data:` lines. Only the chunks below are sent:
// no text, source, tool-call or reasoning chunk. Zod only; no AI SDK import (ADR-0021).

/**
 * The message metadata. It arrives in two chunks, `start` (conversation id and turn number) and
 * `finish` (cutOff), and the client merges them; every field is optional for that reason.
 */
export const qaMessageMetadataSchema = z.object({
  conversationId: z.string().optional(),
  turn: z.number().optional(),
  cutOff: z.boolean().optional(),
});
export type QaMessageMetadata = z.infer<typeof qaMessageMetadataSchema>;

/** The payload schema of each data part, keyed by part name (`data-<name>` on the wire). */
export const qaDataPartSchemas = {
  sources: sourcesEventDataSchema,
  sentence: sentenceViewSchema,
  abstain: abstainEventDataSchema,
  tool: toolDataPartSchema,
  display: displayDataPartSchema,
  confirmation: confirmationViewSchema,
  "ui-intent": uiIntentPartSchema,
  guard: taintRecordSchema,
};
/** The data parts as a type map, for the AI SDK's `UIMessage` generics. */
export type QaDataParts = {
  sources: SourcesEventData;
  sentence: SentenceView;
  abstain: AbstainEventData;
  tool: ToolStepView;
  display: z.infer<typeof displayDataPartSchema>;
  confirmation: ConfirmationView;
  "ui-intent": UiIntentPart;
  guard: TaintRecord;
};

export const qaStreamChunkSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("start"),
    messageId: z.string(),
    messageMetadata: qaMessageMetadataSchema.required({ conversationId: true, turn: true }),
  }),
  z.object({
    type: z.literal("data-sources"),
    id: z.literal("sources"),
    data: sourcesEventDataSchema,
  }),
  z.object({ type: z.literal("data-sentence"), id: z.string(), data: sentenceViewSchema }),
  z.object({
    type: z.literal("data-abstain"),
    id: z.literal("abstain"),
    data: abstainEventDataSchema,
  }),
  z.object({ type: z.literal("data-tool"), id: z.string(), data: toolStepViewSchema }),
  z.object({ type: z.literal("data-display"), id: z.string(), data: displayPartSchema }),
  z.object({ type: z.literal("data-confirmation"), id: z.string(), data: confirmationViewSchema }),
  z.object({ type: z.literal("data-ui-intent"), id: z.string(), data: uiIntentPartSchema }),
  z.object({ type: z.literal("data-guard"), id: z.literal("guard"), data: taintRecordSchema }),
  z.object({ type: z.literal("error"), errorText: z.string() }),
  z.object({
    type: z.literal("finish"),
    messageMetadata: qaMessageMetadataSchema.required({ cutOff: true }),
  }),
]);
export type QaStreamChunk = z.infer<typeof qaStreamChunkSchema>;
export type QaStreamChunkType = QaStreamChunk["type"];

/** The `errorText` of an `error` chunk: `<code>: <message>`, both from the registry. */
export const formatStreamError = (code: StreamErrorCode, message: string): string =>
  `${code}: ${message}`;

/** Reads `formatStreamError` back. A code outside the registry reads as `internal`. */
export const parseStreamError = (text: string): { code: StreamErrorCode; message: string } => {
  const sep = text.indexOf(": ");
  if (sep > 0) {
    const code = streamErrorCodeSchema.safeParse(text.slice(0, sep));
    if (code.success) return { code: code.data, message: text.slice(sep + 2) };
  }
  return { code: "internal", message: text };
};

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
  abstain: z
    .object({
      reason: abstainReasonSchema,
      searched: z.array(z.string()),
      guardReasons: z.array(guardReasonSchema).optional(),
    })
    .nullable(),
  /** Set when the guard tainted the turn (spec 173 D7); absent otherwise. */
  guard: taintRecordSchema.optional(),
  level3: level3StateSchema,
  finishedAt: z.string().nullable(),
  cutOff: z.boolean(),
  /** The turn's tool calls; absent on turns without any and on records from before spec 038. */
  toolCalls: z.array(toolStepViewSchema).optional(),
  /** Display blocks the turn showed; absent on turns with none. Payloads, never raw results. */
  displays: z.array(displayPartSchema).optional(),
  /** The record write the assistant asked for this turn; absent on turns with none. */
  confirmation: confirmationViewSchema.optional(),
  /** The view the question was asked on (spec 042); absent on turns from before it. */
  profileId: assistProfileIdSchema.optional(),
  /** The ids the view sent, as validated; absent on turns from before it. */
  context: z.record(z.string(), z.unknown()).optional(),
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

/** POST /api/qa/turns: the question plus the view it was asked on (spec 042). Not the MCP input. */
export const turnRequestSchema = askRequestSchema.extend({
  ...assistTurnFieldsSchema.shape,
});
export type TurnRequest = z.infer<typeof turnRequestSchema>;

/** `:id` of /api/qa/answers/:id/freshness and /api/qa/conversations/:id. */
export const qaIdParamSchema = z.object({ id: z.string().min(1) });

/** GET /api/qa/conversations and the list_conversations tool. */
export const listConversationsQuerySchema = z.object({ cursor: z.string().optional() });
export type ListConversationsQuery = z.infer<typeof listConversationsQuerySchema>;
