// Lesson and decision records (ADR-0011 decision 1, spec 072 D3): durable knowledge infra-plane
// defines and a knowledge engine owns. Schema version 1. Timestamps are ISO strings, because the
// entry travels through an engine as text. A record's id is its URN, `urn:infra-plane:lesson:<uuid>`
// or `urn:infra-plane:decision:<uuid>`, so citations survive a change of engine.
import { z } from "zod";
import { newId, parseId } from "./ids.js";

export const KNOWLEDGE_SCHEMA_VERSION = 1 as const;

export const KNOWLEDGE_TYPES = ["lesson", "decision", "postmortem"] as const;
export type KnowledgeType = (typeof KNOWLEDGE_TYPES)[number];

export const TITLE_MAX = 200;
export const BODY_MAX = 20_000;
export const TAGS_MAX = 20;
export const TAG_MAX = 60;
export const SOURCES_MAX = 50;
export const OPTIONS_MAX = 10;

const iso = z.iso.datetime({ offset: true });

/** A link kept from a conversation: a record URN or a source reference. Never copied text. */
export const knowledgeSourceSchema = z.object({
  /** A record URN (`urn:infra-plane:...`) or a source reference such as `source:locator`. */
  ref: z.string().trim().min(1).max(500),
  title: z.string().trim().max(TITLE_MAX).optional(),
});
export type KnowledgeSource = z.infer<typeof knowledgeSourceSchema>;

/** A free-form tag; the reserved `infra-plane:` prefix is the adapter's own. */
export const knowledgeTagSchema = z
  .string()
  .trim()
  .min(1)
  .max(TAG_MAX)
  .regex(/^[^\s,]+$/, "a tag has no spaces or commas")
  .refine((t) => !t.toLowerCase().startsWith("infra-plane:"), "the infra-plane: prefix is reserved")
  .refine((t) => !t.toLowerCase().startsWith("urn:"), "a tag is not a URN");

const common = {
  schema: z.literal(KNOWLEDGE_SCHEMA_VERSION),
  title: z.string().trim().min(1).max(TITLE_MAX),
  /** Markdown. */
  body: z.string().max(BODY_MAX),
  tags: z.array(knowledgeTagSchema).max(TAGS_MAX),
  sources: z.array(knowledgeSourceSchema).max(SOURCES_MAX),
  conversationId: z.string().min(1).max(200),
  /** The actor key of whoever confirmed the capture. */
  createdBy: z.string().min(1).max(200),
  createdAt: iso,
};

const urnOf = (type: KnowledgeType) =>
  z.string().refine((s) => parseId(s)?.type === type, `must be a ${type} URN`);

export const lessonRecordSchema = z.object({
  id: urnOf("lesson"),
  type: z.literal("lesson"),
  ...common,
});
export type LessonRecord = z.infer<typeof lessonRecordSchema>;

export const decisionRecordSchema = z.object({
  id: urnOf("decision"),
  type: z.literal("decision"),
  ...common,
  /** The situation that called for the decision. */
  context: z.string().max(BODY_MAX),
  /** What was weighed. */
  options: z.array(z.string().trim().min(1).max(500)).max(OPTIONS_MAX),
  /** What was chosen. */
  choice: z.string().trim().min(1).max(1000),
  /** Why. */
  reasons: z.array(z.string().trim().min(1).max(1000)).max(OPTIONS_MAX),
});
export type DecisionRecord = z.infer<typeof decisionRecordSchema>;

/**
 * A postmortem filed from an incident (spec 066 D10). Its URN is `urn:infra-plane:postmortem:<incident
 * id>`; it has no conversation, so `incidentId` takes its place.
 */
const { conversationId: _conversation, ...commonNoConversation } = common;
export const postmortemRecordSchema = z.object({
  id: urnOf("postmortem"),
  type: z.literal("postmortem"),
  ...commonNoConversation,
  incidentId: z.string().min(1).max(200),
});
export type PostmortemRecord = z.infer<typeof postmortemRecordSchema>;

export const knowledgeRecordSchema = z.discriminatedUnion("type", [
  lessonRecordSchema,
  decisionRecordSchema,
  postmortemRecordSchema,
]);
export type KnowledgeRecord = z.infer<typeof knowledgeRecordSchema>;

/** What a draft carries before an id, an author and a time are put on it. */
export const lessonDraftSchema = lessonRecordSchema.omit({
  id: true,
  schema: true,
  createdBy: true,
  createdAt: true,
});
export type LessonDraft = z.infer<typeof lessonDraftSchema>;

export const decisionDraftSchema = decisionRecordSchema.omit({
  id: true,
  schema: true,
  createdBy: true,
  createdAt: true,
});
export type DecisionDraft = z.infer<typeof decisionDraftSchema>;

export const knowledgeDraftSchema = z.discriminatedUnion("type", [
  lessonDraftSchema,
  decisionDraftSchema,
]);
export type KnowledgeDraft = z.infer<typeof knowledgeDraftSchema>;

export const newKnowledgeUrn = (type: KnowledgeType): string => newId(type);

/** The type a knowledge URN names, or null when it is not a lesson or decision URN. */
export const knowledgeTypeOfUrn = (urn: string): KnowledgeType | null => {
  const type = parseId(urn)?.type;
  return type === "lesson" || type === "decision" || type === "postmortem" ? type : null;
};

/** The record a draft becomes once the operator confirms it. */
export const recordFromDraft = (
  draft: KnowledgeDraft,
  meta: { readonly id: string; readonly createdBy: string; readonly createdAt: Date },
): LessonRecord | DecisionRecord =>
  z.discriminatedUnion("type", [lessonRecordSchema, decisionRecordSchema]).parse({
    ...draft,
    id: meta.id,
    schema: KNOWLEDGE_SCHEMA_VERSION,
    createdBy: meta.createdBy,
    createdAt: meta.createdAt.toISOString(),
  });
