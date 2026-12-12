// Incidents and postmortem drafts on the wire (spec 066, ADR-0045): the incident record's views,
// the operator's requests, and the postmortem draft with its cited sections. An incident is a
// record infra-plane owns (ADR-0011); it is declared by an operator, never by an agent.
import { z } from "zod";
import { actorSchema } from "./actor.js";
import { alertSeveritySchema } from "./alerts.js";
import { entityKeySchema, timelineEventSchema } from "./timeline.js";

export const INCIDENT_STATUSES = ["open", "acknowledged", "resolved"] as const;
export const incidentStatusSchema = z.enum(INCIDENT_STATUSES);
export type IncidentStatus = z.infer<typeof incidentStatusSchema>;

export const INCIDENT_TITLE_MAX = 200;
export const INCIDENT_NOTE_MAX = 4000;
export const INCIDENT_RESOLUTION_MAX = 4000;
export const INCIDENT_MEMBERS_MAX = 200;
export const INCIDENT_ENTITIES_MAX = 20;

/** An incident id is a UUIDv7, so the postmortem URN can reuse it (D10). */
export const INCIDENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const incidentIdSchema = z.string().regex(INCIDENT_ID_PATTERN, "must be an incident id");

/** What an incident groups (D1): alert groups, Inbox items and Timeline events, all by id. */
export const INCIDENT_MEMBER_KINDS = ["alert-group", "inbox-item", "timeline-event"] as const;
export const incidentMemberKindSchema = z.enum(INCIDENT_MEMBER_KINDS);
export type IncidentMemberKind = z.infer<typeof incidentMemberKindSchema>;

export const incidentMemberRefSchema = z
  .object({ kind: incidentMemberKindSchema, id: z.string().min(1).max(300) })
  .strict();
export type IncidentMemberRef = z.infer<typeof incidentMemberRefSchema>;

export const incidentMemberViewSchema = z.object({
  kind: incidentMemberKindSchema,
  id: z.string(),
  addedAt: z.string(),
  addedBy: actorSchema,
  /** True when an alert group joined by itself (D4). */
  auto: z.boolean(),
  /** A short name for the member, from its own record when it can be read; else null. */
  label: z.string().nullable(),
  link: z.string().nullable(),
});
export type IncidentMemberView = z.infer<typeof incidentMemberViewSchema>;

export const incidentNoteSchema = z.object({
  id: z.string(),
  at: z.string(),
  by: actorSchema,
  text: z.string(),
});
export type IncidentNoteView = z.infer<typeof incidentNoteSchema>;

export const incidentPlanLinkSchema = z.object({
  planId: z.string(),
  linkedAt: z.string(),
  by: actorSchema,
});
export type IncidentPlanLinkView = z.infer<typeof incidentPlanLinkSchema>;

export const INCIDENT_EVENT_KINDS = [
  "declared",
  "acknowledged",
  "note",
  "resolved",
  "reopened",
  "postmortem-filed",
] as const;
export const incidentEventKindSchema = z.enum(INCIDENT_EVENT_KINDS);
export type IncidentEventKind = z.infer<typeof incidentEventKindSchema>;

/** Where a filed postmortem lives (D10). */
export const incidentFilingSchema = z.object({
  urn: z.string(),
  store: z.string(),
  filedAt: z.string(),
  filedBy: actorSchema,
});
export type IncidentFilingView = z.infer<typeof incidentFilingSchema>;

export const incidentResolutionSchema = z.object({
  text: z.string(),
  by: actorSchema,
  at: z.string(),
});

/** One line of the incident's evidence: a member alert, a down check or a note's fact. */
export const incidentEvidenceRowSchema = z.object({
  fact: z.string(),
  source: z.string(),
  at: z.string(),
});
export type IncidentEvidenceRow = z.infer<typeof incidentEvidenceRowSchema>;

export const incidentSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  severity: alertSeveritySchema,
  status: incidentStatusSchema,
  entities: z.array(z.string()),
  declaredAt: z.string(),
  declaredBy: actorSchema,
  acknowledgedAt: z.string().nullable(),
  resolvedAt: z.string().nullable(),
  memberCount: z.number().int(),
  noteCount: z.number().int(),
  /** The page of the incident; there is no list page (D7). */
  link: z.string(),
  postmortem: incidentFilingSchema.nullable(),
});
export type IncidentSummary = z.infer<typeof incidentSummarySchema>;

export const incidentViewSchema = incidentSummarySchema.extend({
  version: z.number().int(),
  members: z.array(incidentMemberViewSchema),
  notes: z.array(incidentNoteSchema),
  plans: z.array(incidentPlanLinkSchema),
  acknowledgedBy: actorSchema.nullable(),
  resolution: incidentResolutionSchema.nullable(),
  evidence: z.array(incidentEvidenceRowSchema),
  /** The incident's own events and its members' events, newest first: one Timeline group (D8). */
  events: z.array(timelineEventSchema),
  /** Whether a postmortem draft exists (read it at `/api/incidents/:id/postmortem`). */
  hasDraft: z.boolean(),
});
export type IncidentView = z.infer<typeof incidentViewSchema>;

export const incidentListSchema = z.object({ incidents: z.array(incidentSummarySchema) });
export type IncidentList = z.infer<typeof incidentListSchema>;

/** `list_incidents`: a state, an entity key and a window back from now such as `7d` or `36h`. */
export const INCIDENT_WINDOW_PATTERN = /^[1-9][0-9]{0,2}[hd]$/;
export const incidentsQuerySchema = z.object({
  status: incidentStatusSchema.optional(),
  entity: entityKeySchema.optional(),
  window: z.string().regex(INCIDENT_WINDOW_PATTERN, "must look like 24h or 7d").optional(),
});
export type IncidentsQuery = z.infer<typeof incidentsQuerySchema>;

// --- requests (D2, D6) -----------------------------------------------------------------------

const expectedVersion = z.number().int().min(1).optional();
const title = z.string().trim().min(1).max(INCIDENT_TITLE_MAX);

export const incidentDeclareRequestSchema = z
  .object({
    title,
    severity: alertSeveritySchema,
    /** An Inbox item id (`alert.group:<id>`, `check.down:<id>`, ...) or an alert group id. */
    from: z.string().trim().min(1).max(300),
    entities: z.array(entityKeySchema).max(INCIDENT_ENTITIES_MAX).optional(),
  })
  .strict();
export type IncidentDeclareRequest = z.infer<typeof incidentDeclareRequestSchema>;

export const incidentAcknowledgeRequestSchema = z
  .object({
    note: z.string().trim().min(1).max(INCIDENT_NOTE_MAX).optional(),
    expectedVersion,
  })
  .strict();
export type IncidentAcknowledgeRequest = z.infer<typeof incidentAcknowledgeRequestSchema>;

export const incidentNoteAddRequestSchema = z
  .object({ text: z.string().trim().min(1).max(INCIDENT_NOTE_MAX), expectedVersion })
  .strict();
export type IncidentNoteAddRequest = z.infer<typeof incidentNoteAddRequestSchema>;

export const incidentNoteRemoveRequestSchema = z
  .object({ noteId: z.string().min(1).max(100), expectedVersion })
  .strict();
export type IncidentNoteRemoveRequest = z.infer<typeof incidentNoteRemoveRequestSchema>;

export const incidentMembersSetRequestSchema = z
  .object({
    add: z.array(incidentMemberRefSchema).max(INCIDENT_MEMBERS_MAX).optional(),
    remove: z.array(incidentMemberRefSchema).max(INCIDENT_MEMBERS_MAX).optional(),
    expectedVersion,
  })
  .strict();
export type IncidentMembersSetRequest = z.infer<typeof incidentMembersSetRequestSchema>;

export const incidentPlanLinkRequestSchema = z
  .object({
    planId: z.string().trim().min(1).max(300),
    /** True removes the link; it is what Undo of a link calls. */
    unlink: z.boolean().optional(),
    expectedVersion,
  })
  .strict();
export type IncidentPlanLinkRequest = z.infer<typeof incidentPlanLinkRequestSchema>;

export const incidentResolveRequestSchema = z
  .object({
    resolution: z.string().trim().min(1).max(INCIDENT_RESOLUTION_MAX),
    expectedVersion,
  })
  .strict();
export type IncidentResolveRequest = z.infer<typeof incidentResolveRequestSchema>;

export const incidentVersionRequestSchema = z.object({ expectedVersion }).strict();
export type IncidentVersionRequest = z.infer<typeof incidentVersionRequestSchema>;

// --- the postmortem (D9, D10) ----------------------------------------------------------------

export const POSTMORTEM_SECTIONS = [
  "summary",
  "impact",
  "timeline",
  "cause",
  "went-well",
  "what-to-change",
  "follow-ups",
] as const;
export const postmortemSectionIdSchema = z.enum(POSTMORTEM_SECTIONS);
export type PostmortemSectionId = z.infer<typeof postmortemSectionIdSchema>;

export const POSTMORTEM_SECTION_TITLES: Readonly<Record<PostmortemSectionId, string>> = {
  summary: "Summary",
  impact: "Impact",
  timeline: "Timeline",
  cause: "Cause",
  "went-well": "What went well",
  "what-to-change": "What to change",
  "follow-ups": "Follow-ups",
};

export const POSTMORTEM_BODY_MAX = 8000;

/** What a handle `S<n>` in a draft stands for: one record of the incident, by its own id. */
export const POSTMORTEM_SOURCE_KINDS = ["event", "alert", "note", "audit"] as const;
export const postmortemSourceKindSchema = z.enum(POSTMORTEM_SOURCE_KINDS);
export type PostmortemSourceKind = z.infer<typeof postmortemSourceKindSchema>;

export const postmortemSourceSchema = z.object({
  handle: z.string().regex(/^S[1-9][0-9]*$/),
  kind: postmortemSourceKindSchema,
  /** The record's own id: an incident event, an alert, a note or an audit entry. */
  ref: z.string(),
  at: z.string(),
  label: z.string(),
});
export type PostmortemSource = z.infer<typeof postmortemSourceSchema>;

export const postmortemSentenceSchema = z.object({
  text: z.string(),
  /** The handles the sentence cites, in order. */
  handles: z.array(z.string()),
  /** The sentence carries `[inferred]`: it is a conclusion, or it had no citation (ADR-0050). */
  inferred: z.boolean(),
});
export type PostmortemSentence = z.infer<typeof postmortemSentenceSchema>;

export const postmortemSectionSchema = z.object({
  id: postmortemSectionIdSchema,
  title: z.string(),
  /** Markdown-free text; each sentence ends with its `[S<n>]` markers or `[inferred]`. */
  body: z.string().max(POSTMORTEM_BODY_MAX),
  sentences: z.array(postmortemSentenceSchema),
});
export type PostmortemSection = z.infer<typeof postmortemSectionSchema>;

export const POSTMORTEM_ORIGINS = ["model", "template"] as const;
export const postmortemOriginSchema = z.enum(POSTMORTEM_ORIGINS);
export type PostmortemOrigin = z.infer<typeof postmortemOriginSchema>;

/** Why a draft is the template: no model, or the model failed or answered unreadably. */
export const POSTMORTEM_FALLBACKS = ["no-model", "model-failed", "unreadable"] as const;
export const postmortemFallbackSchema = z.enum(POSTMORTEM_FALLBACKS);
export type PostmortemFallback = z.infer<typeof postmortemFallbackSchema>;

export const postmortemFilingStateSchema = z.object({
  /** True when a knowledge store that can write is configured for postmortems. */
  available: z.boolean(),
  /** Why filing is not available, in words; null when it is. */
  reason: z.string().nullable(),
  store: z.string().nullable(),
});

export const postmortemViewSchema = z.object({
  incidentId: z.string(),
  version: z.number().int(),
  status: z.enum(["draft", "filed"]),
  origin: postmortemOriginSchema,
  fallback: postmortemFallbackSchema.nullable(),
  /** One sentence the page shows when the draft is the template; null otherwise. */
  note: z.string().nullable(),
  draftedAt: z.string(),
  editedAt: z.string().nullable(),
  sources: z.array(postmortemSourceSchema),
  sections: z.array(postmortemSectionSchema),
  filed: incidentFilingSchema.nullable(),
  filing: postmortemFilingStateSchema,
});
export type PostmortemView = z.infer<typeof postmortemViewSchema>;

export const postmortemEditRequestSchema = z
  .object({
    sections: z
      .array(z.object({ id: postmortemSectionIdSchema, body: z.string().max(POSTMORTEM_BODY_MAX) }))
      .min(1)
      .max(POSTMORTEM_SECTIONS.length),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();
export type PostmortemEditRequest = z.infer<typeof postmortemEditRequestSchema>;

export const postmortemFileRequestSchema = z
  .object({
    /** Required when the incident already has a filed postmortem: delete it, then put this one. */
    confirmReplace: z.boolean().optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();
export type PostmortemFileRequest = z.infer<typeof postmortemFileRequestSchema>;

/** The URN a postmortem is filed under (D10). */
export const postmortemUrnOf = (incidentId: string): string =>
  `urn:infra-plane:postmortem:${incidentId}`;
