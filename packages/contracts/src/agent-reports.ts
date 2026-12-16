// Agent reports on the wire (spec 054, ADR-0011): the `agent-report` record as the API serves it.
// One kind today, the weekly digest: five sections of facts, each fact keeping the id of the thing
// it came from, and an overview per section whose every sentence cites fact handles. Nothing here
// names a model vendor; `model` is a label or null.
import { z } from "zod";
import { actorSchema } from "./actor.js";

export const REPORT_KINDS = ["weekly-digest"] as const;
export const reportKindSchema = z.enum(REPORT_KINDS);
export type ReportKind = z.infer<typeof reportKindSchema>;

/** Bump when a stored report would no longer parse with the current schema. */
export const REPORT_SCHEMA_VERSION = 1;

export const DIGEST_SECTION_IDS = ["changed", "failed", "drifted", "unverified", "health"] as const;
export const digestSectionIdSchema = z.enum(DIGEST_SECTION_IDS);
export type DigestSectionId = z.infer<typeof digestSectionIdSchema>;

export const DIGEST_SECTION_TITLES: Readonly<Record<DigestSectionId, string>> = {
  changed: "Changed",
  failed: "Failed",
  drifted: "Drifted",
  unverified: "Unverified",
  health: "Health",
};

/** Facts kept per section (R3); the rest are counted in `omitted`. */
export const DIGEST_FACTS_MAX = 200;
export const DIGEST_FACT_TEXT_MAX = 300;
/** The days a digest covers when the request names no period. */
export const DIGEST_DEFAULT_DAYS = 7;

/** `S<n>`, unique inside one report and never reused, like a cited answer's handles. */
export const reportHandleSchema = z.string().regex(/^S\d+$/);

export const reportFactSchema = z.object({
  handle: reportHandleSchema,
  /** The id of the source thing (timeline entry, plan, backup subject, check). Unique per section. */
  sourceId: z.string().min(1),
  /** One line, no secrets. */
  text: z.string().max(DIGEST_FACT_TEXT_MAX),
  /** ISO time of the fact; null for a state read now. */
  at: z.string().nullable(),
  entity: z.string().nullable(),
  /** An in-app path to the source. */
  link: z.string().nullable(),
});
export type ReportFact = z.infer<typeof reportFactSchema>;

export const reportSentenceSchema = z.object({
  /** The sentence without its `[S<n>]` markers. */
  text: z.string().min(1),
  /** Handles of facts of the same section; at least one. */
  citations: z.array(reportHandleSchema).min(1),
});
export type ReportSentence = z.infer<typeof reportSentenceSchema>;

export const reportSectionSchema = z.object({
  id: digestSectionIdSchema,
  title: z.string(),
  facts: z.array(reportFactSchema).max(DIGEST_FACTS_MAX),
  /** Facts found beyond the cap: "and N more". */
  omitted: z.number().int().nonnegative(),
  /** The source page that holds the omitted facts; null when none was omitted. */
  moreLink: z.string().nullable(),
  /** Empty when no model wrote one. */
  overview: z.array(reportSentenceSchema),
});
export type ReportSection = z.infer<typeof reportSectionSchema>;

export const reportPeriodSchema = z.object({
  /** ISO instants; the period is start inclusive, end exclusive. */
  start: z.string(),
  end: z.string(),
  /** The IANA zone (`IP_TIMEZONE`) the boundaries were computed in. */
  timeZone: z.string(),
});
export type ReportPeriod = z.infer<typeof reportPeriodSchema>;

export const agentReportSchema = z.object({
  id: z.string(),
  kind: reportKindSchema,
  schemaVersion: z.literal(REPORT_SCHEMA_VERSION),
  period: reportPeriodSchema,
  sections: z.array(reportSectionSchema),
  /** The model that wrote the overviews; null when none did. */
  model: z.string().nullable(),
  /** Why something is missing, for example that overviews were skipped; null when nothing is. */
  note: z.string().nullable(),
  createdBy: actorSchema,
  createdAt: z.string(),
  version: z.number().int(),
});
export type AgentReportView = z.infer<typeof agentReportSchema>;

export const reportSectionCountSchema = z.object({
  id: digestSectionIdSchema,
  /** Facts found, shown and omitted together. */
  total: z.number().int().nonnegative(),
});

/** One line of the Reports list. */
export const agentReportSummarySchema = z.object({
  id: z.string(),
  kind: reportKindSchema,
  period: reportPeriodSchema,
  counts: z.array(reportSectionCountSchema),
  /** The text of the report's first fact, for the Reports list; null when it found nothing. */
  headline: z.string().nullable(),
  model: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
});
export type AgentReportSummaryView = z.infer<typeof agentReportSummarySchema>;

/** GET /api/agents/reports; newest first. */
export const agentReportListSchema = z.object({
  reports: z.array(agentReportSummarySchema),
  nextCursor: z.string().nullable(),
});
export type AgentReportList = z.infer<typeof agentReportListSchema>;

export const REPORTS_LIMIT_DEFAULT = 20;
export const REPORTS_LIMIT_MAX = 100;

/** Query of GET /api/agents/reports; values are strings. */
export const reportListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(REPORTS_LIMIT_MAX).optional(),
  cursor: z.string().min(1).optional(),
});

export const reportIdParamSchema = z.object({ id: z.string().min(1).max(200) });

/** Body of POST /api/agents/reports (write now): the last seven days, all sections, unless told. */
export const writeReportRequestSchema = z
  .object({
    kind: reportKindSchema.optional(),
    sections: z.array(digestSectionIdSchema).min(1).optional(),
  })
  .strict();
export type WriteReportRequest = z.infer<typeof writeReportRequestSchema>;

/** The input of the `digest.weekly` job kind: optional period override and section toggles. */
export const digestJobInputSchema = z
  .object({
    periodStart: z.iso.datetime().optional(),
    periodEnd: z.iso.datetime().optional(),
    sections: z.array(digestSectionIdSchema).min(1).optional(),
  })
  .strict();
export type DigestJobInput = z.infer<typeof digestJobInputSchema>;
