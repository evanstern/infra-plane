// Context engines on the wire (spec 082, SPEC 7.4): the engine list and one engine's Overview
// facts. An engine is an external system behind the context-source port (ADR-0015): Akashic
// through its own adapter, any server that speaks the MCP search and fetch convention through the
// generic `source-mcp` adapter. Zod only (ADR-0021).
//
// No URL, token, header or secret value is a field of anything here, and none may become one:
// a test asserts it against a configured token and URL (spec 082 D4).
import { z } from "zod";

/** The Engine state family (additions proposal 5a.1), derived from infra-plane's own search calls. */
export const ENGINE_STATES = ["reachable", "slow", "unreachable", "not-searched"] as const;
export const engineStateSchema = z.enum(ENGINE_STATES);
export type EngineState = z.infer<typeof engineStateSchema>;

/** The calls infra-plane makes of an engine, as recorded. */
export const ENGINE_OPS = ["search", "fetch", "version"] as const;
export const engineOpSchema = z.enum(ENGINE_OPS);
export type EngineOp = z.infer<typeof engineOpSchema>;

export const ENGINE_OUTCOMES = ["ok", "failed", "timed-out"] as const;
export const engineOutcomeSchema = z.enum(ENGINE_OUTCOMES);
export type EngineOutcome = z.infer<typeof engineOutcomeSchema>;

/** How an engine reports versions, from `capabilities()` (spec 082 D6). */
export const ENGINE_VERSIONS = ["exact", "as-indexed", "unknown"] as const;
export const engineVersionsSchema = z.enum(ENGINE_VERSIONS);
export type EngineVersions = z.infer<typeof engineVersionsSchema>;

const count = z.number().int().min(0);

/** The Capability state family (additions proposal 5a.2). */
export const CAPABILITY_STATES = ["reported", "in-part", "not-reported", "unknown"] as const;
export const capabilityStateSchema = z.enum(CAPABILITY_STATES);
export type CapabilityState = z.infer<typeof capabilityStateSchema>;

/** The capabilities this card builds a row for. A later card adds one by one list entry. */
export const ENGINE_CAPABILITY_IDS = ["search", "fetch", "versions"] as const;
export const engineCapabilityIdSchema = z.enum(ENGINE_CAPABILITY_IDS);
export type EngineCapabilityId = z.infer<typeof engineCapabilityIdSchema>;

/**
 * Names no engine may take: `new` is the address of the Add engine form (spec 082 D10). Config
 * validation refuses it with `ENGINE_NAME_RESERVED`.
 */
export const RESERVED_ENGINE_NAMES = ["new"] as const;
export const ENGINE_NAME_RESERVED = "engine-name-reserved";

/** A recorded search outcome. */
export const engineLastSearchSchema = z.object({
  outcome: engineOutcomeSchema,
  at: z.iso.datetime({ offset: true }),
  /** How long the call took, in milliseconds. */
  ms: z.number().int().min(0),
});
export type EngineLastSearch = z.infer<typeof engineLastSearchSchema>;

/** One row of the list: the same shape feeds the tree and the engine page's header. */
export const engineSummarySchema = z.object({
  /** The configured name; the address segment of `/estate/engines/:engine`. */
  name: z.string(),
  /** The adapter's name ("akashic", "source-mcp"); an open string so a later adapter adds a value. */
  adapter: z.string(),
  /** True when the engine is labelled personal (a label only: every question searches it). */
  personal: z.boolean(),
  kind: z.enum(["document", "live"]),
  state: engineStateSchema,
  lastSearch: engineLastSearchSchema.nullable(),
  versions: engineVersionsSchema,
  /** Citations of the engine in the last 7 days, from the per-answer records (spec 082 D5). */
  citations: z.object({
    /** Citations whose handle came from this engine. */
    count: z.number().int().min(0),
    /** Answers in the window that cite the engine at least once. */
    answersCiting: z.number().int().min(0),
    /** Answers in the window. */
    answers: z.number().int().min(0),
  }),
  /** The engine's open Inbox items other than its state (spec 082 D7). */
  needsYou: z.number().int().min(0),
});
export type EngineSummary = z.infer<typeof engineSummarySchema>;

/** GET /api/engines. */
export const engineListSchema = z.object({
  engines: z.array(engineSummarySchema),
  /** The number of distinct adapters among the engines. */
  adapters: z.number().int().min(0),
});
export type EngineList = z.infer<typeof engineListSchema>;

export const engineCapabilityRowSchema = z.object({
  id: engineCapabilityIdSchema,
  state: capabilityStateSchema,
  /** One sentence on what the adapter reports. */
  sentence: z.string(),
});
export type EngineCapabilityRow = z.infer<typeof engineCapabilityRowSchema>;

/**
 * The facts of an unreachable engine (spec 085 D2, D7): the first failed search of the current
 * streak, the length of the streak, the newest error code (a short code, never a message, URL,
 * token or header) and the last time a search answered. Null in the detail when not unreachable.
 */
export const engineUnreachableSchema = z.object({
  since: z.iso.datetime({ offset: true }),
  failuresInRow: z.number().int().min(1),
  error: z.string(),
  lastAnsweredAt: z.iso.datetime({ offset: true }).nullable(),
});
export type EngineUnreachable = z.infer<typeof engineUnreachableSchema>;

/** GET /api/engines/:engine: the row plus the Overview's facts. */
export const engineDetailSchema = z.object({
  engine: engineSummarySchema,
  capabilities: z.array(engineCapabilityRowSchema),
  /** The search latency over 7 days; null medians when no search was recorded. */
  latency: z.object({
    medianMs: z.number().int().min(0).nullable(),
    p95Ms: z.number().int().min(0).nullable(),
    searches: z.number().int().min(0),
  }),
  /**
   * When the engine last answered a search (spec 083 D4), over the recorded calls kept; null when
   * none is recorded. The Try a search card says it when the engine is unreachable.
   */
  lastAnsweredAt: z.iso.datetime({ offset: true }).nullable(),
  /** Where the engine runs; null until the Settings tab can say (TASK-141). */
  runsOn: z.string().nullable(),
  /** Spec 085 D7: the streak facts while the engine's state is `unreachable`; else null. */
  unreachable: engineUnreachableSchema.nullable(),
});
export type EngineDetail = z.infer<typeof engineDetailSchema>;

/** Try a search (spec 083): the query and item id limits, shared by the API and the operations. */
export const ENGINE_QUERY_MAX = 500;
export const ENGINE_ITEM_ID_MAX = 1000;

/** POST /api/engines/:engine/search. */
export const engineSearchRequestSchema = z.object({
  query: z.string().trim().min(1).max(ENGINE_QUERY_MAX),
});
export type EngineSearchRequest = z.infer<typeof engineSearchRequestSchema>;

/** POST /api/engines/:engine/fetch. */
export const engineFetchRequestSchema = z.object({
  id: z.string().min(1).max(ENGINE_ITEM_ID_MAX),
});
export type EngineFetchRequest = z.infer<typeof engineFetchRequestSchema>;

/** One hit as the engine gave it: its own 1-based rank, no score (the port has none). */
export const engineHitSchema = z.object({
  rank: z.number().int().min(1),
  id: z.string(),
  title: z.string(),
  snippet: z.string().nullable(),
});
export type EngineHit = z.infer<typeof engineHitSchema>;

/** The result of one call: an engine that fails or times out is an outcome, not an HTTP error. */
const tryOutcomeShape = {
  /** How long the call took, in milliseconds. */
  ms: z.number().int().min(0),
  outcome: engineOutcomeSchema,
  /** The decorator's short code ("unreachable", "deadline", ...), never an error message. */
  error: z.string().nullable(),
};

export const engineSearchResultSchema = z.object({
  hits: z.array(engineHitSchema),
  ...tryOutcomeShape,
});
export type EngineSearchResult = z.infer<typeof engineSearchResultSchema>;

/** A fetched item; the content is cut to one answer chunk (`truncated` says it was). */
export const engineItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  version: z.string(),
  updatedAt: z.iso.datetime({ offset: true }),
  /** The link to the original, when the engine has one. */
  url: z.string().nullable(),
  content: z.string(),
  truncated: z.boolean(),
});
export type EngineItem = z.infer<typeof engineItemSchema>;

export const engineFetchResultSchema = z.object({
  /** Null when the engine no longer has the item, or when the call did not succeed. */
  item: engineItemSchema.nullable(),
  ...tryOutcomeShape,
});
export type EngineFetchResult = z.infer<typeof engineFetchResultSchema>;

// ---- Retrieval tab (spec 084) ----

/** Why an answer routed an engine and did not cite it (spec 084 D7). */
export const RETRIEVAL_REASONS = [
  "no-hit",
  "not-in-time",
  "failed",
  "not-searched-unreachable",
] as const;
export const retrievalReasonSchema = z.enum(RETRIEVAL_REASONS);
export type RetrievalReason = z.infer<typeof retrievalReasonSchema>;

/** The newest freshness check of a cited document (spec 084 D1, D5); null: never checked. */
export const RETRIEVAL_CHECKS = ["fresh", "stale", "gone", "unknown", "as-of"] as const;
export const retrievalCheckSchema = z.enum(RETRIEVAL_CHECKS);
export type RetrievalCheck = z.infer<typeof retrievalCheckSchema>;

/** One day of the 14-day chart; `day` is a calendar date in the deployment's time zone. */
export const retrievalDaySchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  citations: count,
});
export type RetrievalDay = z.infer<typeof retrievalDaySchema>;

/** A document cited from the engine in the last 7 days. Titles and versions only, never content. */
export const retrievalDocumentSchema = z.object({
  itemId: z.string(),
  title: z.string(),
  /** The newest version cited. */
  version: z.string(),
  citations: count,
  /** The newest freshness check of this document; null when none was made. */
  check: retrievalCheckSchema.nullable(),
  /** The newest answer that cited it. */
  answerId: z.string(),
  conversationId: z.string(),
});
export type RetrievalDocument = z.infer<typeof retrievalDocumentSchema>;

/** Golden cases that expect this engine, from the latest finished run of each set (spec 084 D6). */
export const retrievalEvaluationSchema = z.object({
  /** Cases in the configured sets whose `mustCite` names this engine. */
  expectedCases: count,
  /** Of those, the ones scored in the latest finished run of their set. */
  cases: count,
  passed: count,
  /** Supported citations over judged citations of those cases; null with none judged. */
  citationPrecision: z.number().min(0).max(1).nullable(),
  /** The newest finished run among those sets; null when none of them has run. */
  lastRunAt: z.iso.datetime({ offset: true }).nullable(),
  /** The sets that hold such a case. */
  sets: z.array(z.string()),
});
export type RetrievalEvaluation = z.infer<typeof retrievalEvaluationSchema>;

/** An answer that routed the engine and did not cite it. The question is the operator's own. */
export const retrievalMissSchema = z.object({
  answerId: z.string(),
  conversationId: z.string(),
  /** The first 120 characters of the question. */
  question: z.string(),
  at: z.iso.datetime({ offset: true }),
  reason: retrievalReasonSchema,
});
export type RetrievalMiss = z.infer<typeof retrievalMissSchema>;

/** GET /api/engines/:engine/retrieval. Every number is counted from infra-plane's own records. */
export const engineRetrievalSchema = z.object({
  engine: z.string(),
  /** The deployment's IANA zone (IP_TIMEZONE); the days of the chart are days in it. */
  timeZone: z.string(),
  stats: z.object({
    /** Answers (state answered, 7 days) and those citing the engine at least once. */
    answers: count,
    answersCiting: count,
    citations: count,
    stale: count,
    gone: count,
    /** Answers in which the engine was routed and timed out. */
    timeouts: count,
    latency: z.object({
      medianMs: count.nullable(),
      p95Ms: count.nullable(),
      searches: count,
    }),
  }),
  /**
   * When the oldest stored freshness check in the window was made: the stale and gone figures count
   * from here (checks are stored when an answer's citations are checked). Null: none stored yet.
   */
  countingFrom: z.iso.datetime({ offset: true }).nullable(),
  /** 14 days, oldest first, the last being today. */
  perDay: z.array(retrievalDaySchema),
  mostCited: z.array(retrievalDocumentSchema),
  /** Null: no golden case expects this engine. */
  evaluation: retrievalEvaluationSchema.nullable(),
  didNotHelp: z.array(retrievalMissSchema),
});
export type EngineRetrieval = z.infer<typeof engineRetrievalSchema>;

// ---- Health tab (spec 085) ----

/** One half-hour of the reachability strip (spec 085 D5), classified from the recorded searches. */
export const HEALTH_CELL_STATES = ["answered", "slow", "failed", "no-calls"] as const;
export const healthCellStateSchema = z.enum(HEALTH_CELL_STATES);
export type HealthCellState = z.infer<typeof healthCellStateSchema>;

export const healthCellSchema = z.object({
  /** The start of the half-hour. */
  start: z.iso.datetime({ offset: true }),
  state: healthCellStateSchema,
  /** Searches recorded in the half-hour, and how many of them failed or timed out. */
  searches: count,
  failures: count,
});
export type HealthCell = z.infer<typeof healthCellSchema>;

/** One row per call type: the newest outcome and the calls and failures of the last 24 hours. */
export const healthRowSchema = z.object({
  op: engineOpSchema,
  newest: z
    .object({ outcome: engineOutcomeSchema, at: z.iso.datetime({ offset: true }) })
    .nullable(),
  calls: count,
  failures: count,
});
export type HealthRow = z.infer<typeof healthRowSchema>;

/** GET /api/engines/:engine/health. Built only from the engine-call records; no engine is called. */
export const engineHealthSchema = z.object({
  engine: z.string(),
  state: engineStateSchema,
  /** The 24 hours the strip covers: 48 half-hours, oldest first, the last holding `windowEnd`. */
  windowStart: z.iso.datetime({ offset: true }),
  windowEnd: z.iso.datetime({ offset: true }),
  /**
   * Set when the call ring is full and its oldest call is newer than `windowStart`: the strip
   * counts from then, and earlier cells read as no calls. Null otherwise.
   */
  countingFrom: z.iso.datetime({ offset: true }).nullable(),
  cells: z.array(healthCellSchema).length(48),
  /** The slow limit in milliseconds (the search deadline times the slow fraction). */
  slowLimitMs: count,
  rows: z.array(healthRowSchema),
  unreachable: engineUnreachableSchema.nullable(),
});
export type EngineHealth = z.infer<typeof engineHealthSchema>;
