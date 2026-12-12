// Knowledge capture on the wire (specs/072-knowledge-capture): what a conversation can be captured
// as, the draft the assistant makes for the operator to edit, and the submit that turns the edited
// draft into a confirmation on the conversation. Zod only (ADR-0021).
import { z } from "zod";
import { confirmationViewSchema } from "./qa.js";

export const CAPTURE_KINDS = ["lesson", "decision", "runbook"] as const;
export const captureKindSchema = z.enum(CAPTURE_KINDS);
export type CaptureKind = z.infer<typeof captureKindSchema>;

/** GET /api/qa/capture: the kinds this deployment can capture, and the repositories for runbooks. */
export const captureOptionsSchema = z.object({
  kinds: z.array(captureKindSchema),
  /** `owner/name` of every repository a runbook change may target. */
  repos: z.array(z.string()),
});
export type CaptureOptions = z.infer<typeof captureOptionsSchema>;

const sourceSchema = z.object({
  ref: z.string().min(1).max(500),
  title: z.string().max(200).optional(),
});

/** POST /api/qa/conversations/:id/capture/draft */
export const captureDraftRequestSchema = z.object({
  kind: captureKindSchema,
  /** Runbook only: the repository and the file to create or replace. */
  repo: z.string().max(200).optional(),
  path: z.string().max(500).optional(),
  base: z.string().max(200).optional(),
});
export type CaptureDraftRequest = z.infer<typeof captureDraftRequestSchema>;

const knowledgeFields = {
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
  sources: z.array(sourceSchema),
};

/** The draft the operator edits, and sends back unchanged in shape to submit. */
export const captureDraftSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("lesson"), ...knowledgeFields }),
  z.object({
    kind: z.literal("decision"),
    ...knowledgeFields,
    context: z.string(),
    options: z.array(z.string()),
    choice: z.string(),
    reasons: z.array(z.string()),
  }),
  z.object({
    kind: z.literal("runbook"),
    repo: z.string(),
    base: z.string(),
    path: z.string(),
    /** The pull request title and description. */
    title: z.string(),
    body: z.string(),
    /** The whole new content of the file. */
    content: z.string(),
    /** The file as it stands on `base`; null when the path is new. Shown beside the draft. */
    current: z.string().nullable(),
  }),
]);
export type CaptureDraft = z.infer<typeof captureDraftSchema>;

/** POST /api/qa/conversations/:id/capture: the edited draft; `answerId` defaults to the last turn. */
export const captureSubmitRequestSchema = z.object({
  answerId: z.string().max(200).optional(),
  draft: captureDraftSchema,
});
export type CaptureSubmitRequest = z.infer<typeof captureSubmitRequestSchema>;

/** The confirmation now waiting on `answerId`, to settle through the confirmation endpoints. */
export const captureSubmitResponseSchema = z.object({
  answerId: z.string(),
  confirmation: confirmationViewSchema,
});
export type CaptureSubmitResponse = z.infer<typeof captureSubmitResponseSchema>;

/** POST /api/qa/answers/:id/research: opens a research item for an abstained answer. */
export const researchOpenedSchema = z.object({
  itemId: z.string(),
  /** The inbox page of the item. */
  href: z.string(),
});
export type ResearchOpened = z.infer<typeof researchOpenedSchema>;
