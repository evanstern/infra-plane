// Plugin protocol (spec 126, D1): the wire contract between infra-plane and an out-of-process
// adapter plugin. A plugin is an MCP server (Streamable HTTP). For each read port it implements it
// exposes one tool per port method, named `<port>.<method>`, with an input and an output schema;
// results travel as `structuredContent`. Dates are ISO 8601 strings on the wire. A plugin signals a
// port error with an MCP error result whose structured content is `{ code, message }`.
//
// Tool names, by port prefix (the port's method in brackets):
//
//   plugin.describe                     the handshake, always present
//   checks.list                         CheckSourcePort            [listChecks]
//   logs.query                          LogQueryPort               [query]
//   logs.count                          LogQueryPort               [countOverTime]
//   logs.native                         LogQueryPort               [queryNative; only with nativeQuery]
//   metrics.hosts                       MetricsSourcePort          [listHosts]
//   metrics.containers                  MetricsSourcePort          [listContainers; only with containers]
//   expiry.read                         ExpirySourcePort           [read]
//
// `LogQueryPort.compile` is pure and local: it needs no tool. Nothing here names a vendor; a secret
// is never part of a message (ADR-0002). The published JSON Schemas under docs/plugin-protocol/ are
// generated from these schemas (`PLUGIN_SCHEMA_FILES`) and a drift test keeps them in step.
import { z } from "zod";
import { EXPIRY_ERROR_WORDS, EXPIRY_KINDS } from "./expiry.js";
import { CHECK_KINDS, HOST_STATUSES } from "./health.js";
import { LOG_LEVELS } from "./logs.js";

/** The protocol version `plugin.describe` must report. */
export const PLUGIN_PROTOCOL_VERSION = 1;

export const PLUGIN_PORTS = ["checks", "logs", "metrics", "expiry"] as const;
export const pluginPortSchema = z.enum(PLUGIN_PORTS);
export type PluginPort = z.infer<typeof pluginPortSchema>;

/** Limits both sides hold: a reply over any of them is off the contract. */
export const PLUGIN_LIMITS = {
  /** A reply's size, serialized, in bytes (D4). */
  replyBytes: 1_048_576,
  checks: 5000,
  /** Equal to the check-source port's MAX_CHECK_RESULTS. */
  resultsPerCheck: 50,
  conditionsPerResult: 50,
  logLines: 10_000,
  logBuckets: 10_000,
  hosts: 5000,
  containers: 20_000,
  expiryItems: 5000,
  expiryTunnels: 5000,
  expiryErrors: 5000,
  selectorGroups: 50,
  selectorsPerGroup: 50,
  terms: 50,
  labelsPerLine: 100,
  text: 65_536,
  short: 1024,
} as const;

const L = PLUGIN_LIMITS;

/** An ISO 8601 instant with an offset, for example `2026-01-01T00:00:00.000Z`. */
export const wireDateSchema = z.iso.datetime({ offset: true });
const shortText = z.string().max(L.short);
const idText = z.string().min(1).max(L.short);
const pct = z.number().min(0).max(100).nullable();

// --- errors ----------------------------------------------------------------------------------

export const PLUGIN_ERROR_CODES = [
  "Unreachable",
  "Forbidden",
  "Invalid",
  "Unsupported",
  "NotFound",
] as const;
export const pluginErrorCodeSchema = z.enum(PLUGIN_ERROR_CODES);
export type PluginErrorCode = z.infer<typeof pluginErrorCodeSchema>;

/** The `PortError` codes each port may signal; `NotFound` belongs to the expiry port alone. */
export const PLUGIN_PORT_ERROR_CODES: Readonly<Record<PluginPort, readonly PluginErrorCode[]>> = {
  checks: ["Unreachable", "Forbidden", "Invalid", "Unsupported"],
  logs: ["Unreachable", "Forbidden", "Invalid", "Unsupported"],
  metrics: ["Unreachable", "Forbidden", "Invalid", "Unsupported"],
  expiry: ["Unreachable", "Forbidden", "Invalid", "Unsupported", "NotFound"],
};

/** The structured content of an MCP error result. The message never carries a credential. */
export const pluginErrorSchema = z.object({
  code: pluginErrorCodeSchema,
  message: z.string().max(L.short),
});
export type PluginError = z.infer<typeof pluginErrorSchema>;

// --- capabilities and describe ---------------------------------------------------------------

export const checksCapabilitiesSchema = z.object({
  conditions: z.boolean(),
  interval: z.boolean(),
  history: z.boolean(),
});
export const logsCapabilitiesSchema = z.object({
  nativeQuery: z.boolean(),
  language: shortText.nullable(),
  retentionDays: z.number().int().positive().nullable(),
  labels: z.boolean(),
});
export const metricsCapabilitiesSchema = z.object({ containers: z.boolean() });
export const expiryCapabilitiesSchema = z.object({ items: z.boolean(), tunnels: z.boolean() });

export const pluginPortEntrySchema = z.discriminatedUnion("port", [
  z.object({ port: z.literal("checks"), capabilities: checksCapabilitiesSchema }),
  z.object({ port: z.literal("logs"), capabilities: logsCapabilitiesSchema }),
  z.object({ port: z.literal("metrics"), capabilities: metricsCapabilitiesSchema }),
  z.object({ port: z.literal("expiry"), capabilities: expiryCapabilitiesSchema }),
]);
export type PluginPortEntry = z.infer<typeof pluginPortEntrySchema>;

/** `plugin.describe` takes no input. */
export const pluginDescribeInputSchema = z.object({});
export const pluginDescribeSchema = z.object({
  protocol: z.literal(PLUGIN_PROTOCOL_VERSION),
  name: z.string().min(1).max(128),
  version: z.string().min(1).max(64),
  ports: z.array(pluginPortEntrySchema).max(PLUGIN_PORTS.length),
});
export type PluginDescribe = z.infer<typeof pluginDescribeSchema>;

// --- checks ----------------------------------------------------------------------------------

export const wireCheckResultSchema = z.object({
  at: wireDateSchema,
  success: z.boolean(),
  durationMs: z.number().min(0).nullable(),
  failedConditions: z.array(shortText).max(L.conditionsPerResult),
  error: shortText.nullable(),
});

export const wireCheckSchema = z.object({
  id: idText,
  group: shortText.nullable(),
  name: idText,
  kind: z.enum(CHECK_KINDS),
  intervalSec: z.number().int().positive().nullable(),
  /** Newest first. */
  results: z.array(wireCheckResultSchema).max(L.resultsPerCheck),
  entity: shortText.nullable().optional(),
  alsoEntities: z.array(shortText).max(50).optional(),
});

export const checksListInputSchema = z.object({});
export const checksListOutputSchema = z.object({
  checks: z.array(wireCheckSchema).max(L.checks),
});

// --- logs ------------------------------------------------------------------------------------

export const wireLogLevelSchema = z.enum(LOG_LEVELS);

export const wireLabelSelectorSchema = z.object({ label: idText, value: z.string().max(L.short) });

/** The neutral query: groups are OR-ed, the selectors inside a group are AND-ed. */
const logQueryFields = {
  selectors: z
    .array(z.array(wireLabelSelectorSchema).max(L.selectorsPerGroup))
    .max(L.selectorGroups),
  terms: z.array(shortText).max(L.terms),
  excludeTerms: z.array(shortText).max(L.terms),
  level: wireLogLevelSchema.nullable(),
  from: wireDateSchema,
  to: wireDateSchema,
};

export const wireLogLineSchema = z.object({
  at: wireDateSchema,
  labels: z.record(z.string().max(L.short), z.string().max(L.short)),
  level: wireLogLevelSchema.nullable(),
  /** Raw as the store holds it; infra-plane redacts and cuts it. */
  text: z.string().max(L.text),
});

export const logsQueryInputSchema = z.object({
  ...logQueryFields,
  limit: z.number().int().min(1).max(L.logLines),
});
/** Lines newest first, at most `limit`. */
export const logsLinesOutputSchema = z.object({
  lines: z.array(wireLogLineSchema).max(L.logLines),
  more: z.boolean(),
});
export const logsQueryOutputSchema = logsLinesOutputSchema;

export const logsCountInputSchema = z.object({
  ...logQueryFields,
  stepSec: z.number().int().positive(),
});
/** Buckets ascending by time, `stepSec` wide. */
export const logsCountOutputSchema = z.object({
  buckets: z
    .array(z.object({ at: wireDateSchema, count: z.number().int().min(0) }))
    .max(L.logBuckets),
});

export const logsNativeInputSchema = z.object({
  text: z.string().min(1).max(L.text),
  from: wireDateSchema,
  to: wireDateSchema,
  limit: z.number().int().min(1).max(L.logLines),
});
export const logsNativeOutputSchema = logsLinesOutputSchema;

// --- metrics ---------------------------------------------------------------------------------

export const wireHostSampleSchema = z.object({
  id: idText,
  name: idText,
  entity: shortText.optional(),
  status: z.enum(HOST_STATUSES),
  cpuPct: pct,
  memPct: pct,
  diskPct: pct,
  at: wireDateSchema,
});
export const wireContainerSampleSchema = z.object({
  host: idText,
  name: idText,
  cpuPct: pct,
  memBytes: z.number().min(0).nullable(),
  at: wireDateSchema,
});

export const metricsHostsInputSchema = z.object({});
export const metricsHostsOutputSchema = z.object({
  hosts: z.array(wireHostSampleSchema).max(L.hosts),
});
export const metricsContainersInputSchema = z.object({});
export const metricsContainersOutputSchema = z.object({
  containers: z.array(wireContainerSampleSchema).max(L.containers),
});

// --- expiry ----------------------------------------------------------------------------------

export const wireExpiryItemSchema = z.object({
  id: idText,
  kind: z.enum(EXPIRY_KINDS),
  subject: idText,
  entity: shortText.nullable().optional(),
  notAfter: wireDateSchema,
  /** One line; no secret. */
  detail: shortText,
});
export const wireExpiryTunnelSchema = z.object({
  id: idText,
  subject: idText,
  entity: shortText.nullable().optional(),
  online: z.boolean(),
  lastSeen: wireDateSchema.nullable(),
});
export const wireExpirySubjectErrorSchema = z.object({
  id: idText,
  word: z.enum(EXPIRY_ERROR_WORDS),
});

export const expiryReadInputSchema = z.object({});
export const expiryReadOutputSchema = z.object({
  items: z.array(wireExpiryItemSchema).max(L.expiryItems),
  tunnels: z.array(wireExpiryTunnelSchema).max(L.expiryTunnels),
  errors: z.array(wireExpirySubjectErrorSchema).max(L.expiryErrors),
});

// --- the tool table --------------------------------------------------------------------------

export interface PluginToolSpec {
  /** The port the tool belongs to; null for `plugin.describe`. */
  readonly port: PluginPort | null;
  readonly description: string;
  readonly input: z.ZodType;
  readonly output: z.ZodType;
}

export const PLUGIN_TOOLS = {
  "plugin.describe": {
    port: null,
    description: "Names the plugin, its protocol version and the ports it offers.",
    input: pluginDescribeInputSchema,
    output: pluginDescribeSchema,
  },
  "checks.list": {
    port: "checks",
    description: "Every check the monitor runs, each with its newest results first.",
    input: checksListInputSchema,
    output: checksListOutputSchema,
  },
  "logs.query": {
    port: "logs",
    description: "Log lines matching a neutral query, newest first.",
    input: logsQueryInputSchema,
    output: logsQueryOutputSchema,
  },
  "logs.count": {
    port: "logs",
    description: "Counts of the lines matching a neutral query, in ascending time buckets.",
    input: logsCountInputSchema,
    output: logsCountOutputSchema,
  },
  "logs.native": {
    port: "logs",
    description: "Log lines for a query in the store's own language. Offered when nativeQuery.",
    input: logsNativeInputSchema,
    output: logsNativeOutputSchema,
  },
  "metrics.hosts": {
    port: "metrics",
    description: "The latest sample of every host.",
    input: metricsHostsInputSchema,
    output: metricsHostsOutputSchema,
  },
  "metrics.containers": {
    port: "metrics",
    description: "The latest sample of every container. Offered when containers.",
    input: metricsContainersInputSchema,
    output: metricsContainersOutputSchema,
  },
  "expiry.read": {
    port: "expiry",
    description: "What expires, which tunnels are up, and the subjects that could not be read.",
    input: expiryReadInputSchema,
    output: expiryReadOutputSchema,
  },
} as const satisfies Record<string, PluginToolSpec>;

export type PluginToolName = keyof typeof PLUGIN_TOOLS;
export const PLUGIN_TOOL_NAMES = Object.keys(PLUGIN_TOOLS) as PluginToolName[];

/** The tools a port must serve, whatever its capabilities. */
export const PLUGIN_REQUIRED_TOOLS: Readonly<Record<PluginPort, readonly PluginToolName[]>> = {
  checks: ["checks.list"],
  logs: ["logs.query", "logs.count"],
  metrics: ["metrics.hosts"],
  expiry: ["expiry.read"],
};

export type ChecksListOutput = z.infer<typeof checksListOutputSchema>;
export type LogsQueryInput = z.infer<typeof logsQueryInputSchema>;
export type LogsCountInput = z.infer<typeof logsCountInputSchema>;
export type LogsNativeInput = z.infer<typeof logsNativeInputSchema>;
export type LogsLinesOutput = z.infer<typeof logsLinesOutputSchema>;
export type LogsCountOutput = z.infer<typeof logsCountOutputSchema>;
export type MetricsHostsOutput = z.infer<typeof metricsHostsOutputSchema>;
export type MetricsContainersOutput = z.infer<typeof metricsContainersOutputSchema>;
export type ExpiryReadOutput = z.infer<typeof expiryReadOutputSchema>;

// --- published JSON Schemas ------------------------------------------------------------------

/**
 * The files under docs/plugin-protocol/ and the schema each holds: one input and one output per
 * tool (`<tool>.input.schema.json`, `<tool>.output.schema.json`) and `error.schema.json`. The
 * drift test generates JSON Schema from these (draft 2020-12) and compares.
 */
export const PLUGIN_SCHEMA_FILES: Readonly<Record<string, z.ZodType>> = {
  "error.schema.json": pluginErrorSchema,
  ...Object.fromEntries(
    PLUGIN_TOOL_NAMES.flatMap((tool) => [
      [`${tool}.input.schema.json`, PLUGIN_TOOLS[tool].input],
      [`${tool}.output.schema.json`, PLUGIN_TOOLS[tool].output],
    ]),
  ),
};
