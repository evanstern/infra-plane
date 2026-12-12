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
  /** Where the engine runs; null until the Settings tab can say (TASK-141). */
  runsOn: z.string().nullable(),
});
export type EngineDetail = z.infer<typeof engineDetailSchema>;
