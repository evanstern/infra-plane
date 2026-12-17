// Display blocks on the wire (spec 039, ADR-0024). A display part is a kind, a handle and view
// options; the payload is built on the server from a tool result the model named by its handle.
// The model never writes a row, a fact or a line. Zod only (ADR-0021).
import { z } from "zod";
import { actorSchema } from "./actor.js";
import { blastRadiusSchema } from "./dependencies.js";
import { deployPreviewSchema } from "./deploys.js";
import { taintRecordSchema } from "./guard.js";
import {
  planActionSchema,
  planBriefSchema,
  planRawChangeSchema,
  planStatusSchema,
  planStepKindSchema,
  planWarningSchema,
} from "./plans.js";

/** Kinds phase 1 knows (ADR-0024 decision 3). */
export const DISPLAY_KINDS = [
  "table",
  "entity",
  "log",
  "steps",
  "plan",
  "chart",
  "stat",
  "diff",
  "diagram",
] as const;
export type DisplayKind = (typeof DISPLAY_KINDS)[number];
/** The kinds a `show` call can ask for; `steps` is the turn's own tool rows. */
export const SHOWABLE_KINDS = [
  "table",
  "entity",
  "log",
  "chart",
  "stat",
  "diff",
  "diagram",
] as const;
export type ShowableKind = (typeof SHOWABLE_KINDS)[number];

/** Limits (ADR-0024 decision 4, SPEC section 11.11). */
export const TABLE_MAX_ROWS = 200;
export const LOG_MAX_LINES = 500;
export const ENTITY_MAX_FACTS = 8;
/** Phase 2 limits (spec 041): at most two series and one threshold, four stats, 60 nodes. */
export const CHART_MAX_SERIES = 2;
export const STAT_MAX = 4;
export const DIFF_MAX_LINES = 400;
export const DIAGRAM_MAX_NODES = 60;

/** A value copied from a stored result. */
export const scalarSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export type Scalar = z.infer<typeof scalarSchema>;

export const COLUMN_TYPES = ["text", "number", "state", "time"] as const;
export const tableColumnSchema = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum(COLUMN_TYPES),
});
export type TableColumn = z.infer<typeof tableColumnSchema>;

export const tablePayloadSchema = z.object({
  columns: z.array(tableColumnSchema),
  rows: z.array(z.record(z.string(), scalarSchema)).max(TABLE_MAX_ROWS),
});
export type TablePayload = z.infer<typeof tablePayloadSchema>;

export const entityPillSchema = z.object({
  label: z.string(),
  /** The state value the pill shows, as the result carries it. */
  state: z.string(),
});
export const entityFactSchema = z.object({ label: z.string(), value: scalarSchema });
export const entityPayloadSchema = z.object({
  /** What the entity is: `vm`, `backup subject` or `plan`. */
  kind: z.string(),
  name: z.string(),
  placement: z.string().nullable(),
  pills: z.array(entityPillSchema),
  facts: z.array(entityFactSchema).max(ENTITY_MAX_FACTS),
});
export type EntityPayload = z.infer<typeof entityPayloadSchema>;

export const logLineSchema = z.object({ at: z.string().nullable(), text: z.string() });
export const logPayloadSchema = z.object({
  lines: z.array(logLineSchema).max(LOG_MAX_LINES),
});
export type LogPayload = z.infer<typeof logPayloadSchema>;

/** A chart (spec 041): series of points copied from a stored result, one optional threshold. */
export const chartPointSchema = z.object({ t: z.string(), v: z.number() });
export const chartSeriesSchema = z.object({
  label: z.string(),
  points: z.array(chartPointSchema),
});
export const chartPayloadSchema = z.object({
  series: z.array(chartSeriesSchema).max(CHART_MAX_SERIES),
  /** Only when the stored result carries one; never invented. */
  threshold: z.object({ label: z.string(), value: z.number() }).nullable(),
  unit: z.string(),
  /** The newest value as text, so the figure never lives only in the graphic. */
  lastValueText: z.string(),
  /** The data behind the chart, for the disclosure. */
  table: tablePayloadSchema,
});
export type ChartPayload = z.infer<typeof chartPayloadSchema>;

/** Up to four counts computed from a stored list. */
export const statItemSchema = z.object({
  label: z.string(),
  value: z.number(),
  unit: z.string().optional(),
});
export const statPayloadSchema = z.object({ stats: z.array(statItemSchema).max(STAT_MAX) });
export type StatPayload = z.infer<typeof statPayloadSchema>;

/** A field-level diff of two stored results of the same operation. */
export const diffSideSchema = z.object({ label: z.string(), handle: z.string(), asOf: z.string() });
export const diffLineSchema = z.object({
  /** `-` the left value, `+` the right value. */
  sign: z.enum(["-", "+"]),
  /** A dotted key of the redacted result. */
  key: z.string(),
  value: scalarSchema,
  /** The unified line, for example `- status: running`. */
  text: z.string(),
});
export const diffPayloadSchema = z.object({
  /** The result `against` named: the older side, shown with `-`. */
  left: diffSideSchema,
  /** The result `handle` named: shown with `+`. */
  right: diffSideSchema,
  lines: z.array(diffLineSchema).max(DIFF_MAX_LINES),
  /** Keys that are equal on both sides and so omitted. */
  unchanged: z.number(),
});
export type DiffPayload = z.infer<typeof diffPayloadSchema>;

/** A structured graph; the page lays it out. Never model-written text (ADR-0024). */
export const diagramNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.string(),
  state: z.string().optional(),
});
export const diagramEdgeSchema = z.object({ from: z.string(), to: z.string(), label: z.string() });
export const diagramPayloadSchema = z.object({
  nodes: z.array(diagramNodeSchema).max(DIAGRAM_MAX_NODES),
  edges: z.array(diagramEdgeSchema),
  direction: z.enum(["LR", "TB"]),
});
export type DiagramPayload = z.infer<typeof diagramPayloadSchema>;

/** One tool call of the turn, without any result. */
export const stepsRowSchema = z.object({
  callId: z.string(),
  operation: z.string(),
  arguments: z.unknown(),
  state: z.enum(["running", "succeeded", "refused", "failed"]),
  durationMs: z.number().nullable(),
  summary: z.string().nullable(),
  handle: z.string().nullable(),
});
export const stepsPayloadSchema = z.object({ steps: z.array(stepsRowSchema) });
export type StepsPayload = z.infer<typeof stepsPayloadSchema>;

/**
 * A plan the assistant proposed (spec 040, SPEC 11.11), built from the created plan read back
 * from the store. First plan of a turn is `full`, a further one a `row`, a destructive one always
 * `compact`.
 */
const planCommon = {
  planId: z.string(),
  version: z.number(),
  status: planStatusSchema,
  action: planActionSchema,
  /** One line, for example "Reboot vm-example-01". */
  title: z.string(),
  /** A workload plan (spec 044) has no node, and a host not placed on a VM no VMID. */
  target: z.object({ vmid: z.number().nullable(), name: z.string(), node: z.string().nullable() }),
  destructive: z.boolean(),
  /** An app path to the plan page. */
  planPath: z.string(),
  /** Set when the guard tainted the turn that proposed it (spec 173 D8): "Open to review". */
  taint: taintRecordSchema.optional(),
};
export const planPayloadSchema = z.discriminatedUnion("variant", [
  z.object({
    variant: z.literal("full"),
    ...planCommon,
    expectedResult: z.string(),
    steps: z.array(z.object({ index: z.number(), kind: planStepKindSchema })),
    expiresAt: z.string(),
    proposedBy: actorSchema,
    via: z.literal("assistant"),
    rawChange: planRawChangeSchema,
    /** Computed when the plan was made (spec 055); absent on plans made before it. */
    blastRadius: blastRadiusSchema.optional(),
    /** What a stack plan shows before approval (spec 058): each preview the runner offers. */
    previews: z.array(deployPreviewSchema).optional(),
    /** Spec 081: warnings an approval must override on the plan page; absent when none. */
    warnings: z.array(planWarningSchema).optional(),
    /** The plan's brief (spec 140), so the block opens on it; absent on plans made before it. */
    brief: planBriefSchema.optional(),
  }),
  z.object({ variant: z.literal("row"), ...planCommon }),
  z.object({
    variant: z.literal("compact"),
    ...planCommon,
    /** The first line of what is lost; the loss list is read on the plan page. */
    loss: z.string(),
  }),
]);
export type PlanPayload = z.infer<typeof planPayloadSchema>;

export const displayCapSchema = z.object({ shown: z.number(), total: z.number() });
export type DisplayCap = z.infer<typeof displayCapSchema>;

const frame = {
  /** Stable within the turn: the id of the `show` call that asked for it. */
  id: z.string(),
  /** The handle of the tool result the block shows. */
  handle: z.string(),
  caption: z.string(),
  /** Null when nothing was cut. */
  cap: displayCapSchema.nullable(),
  /** The same block as plain text, for MCP clients and kinds a client does not know. */
  fallbackText: z.string(),
  /** ISO time of the stored result; a block shown again shows the result as it was. */
  asOf: z.string(),
  /** An app path to the page that shows the same data; null when none does. */
  openFullSize: z.string().nullable(),
};

const known = [
  z.object({ ...frame, kind: z.literal("chart"), payload: chartPayloadSchema }),
  z.object({ ...frame, kind: z.literal("stat"), payload: statPayloadSchema }),
  z.object({ ...frame, kind: z.literal("diff"), payload: diffPayloadSchema }),
  z.object({ ...frame, kind: z.literal("diagram"), payload: diagramPayloadSchema }),
  z.object({ ...frame, kind: z.literal("table"), payload: tablePayloadSchema }),
  z.object({ ...frame, kind: z.literal("entity"), payload: entityPayloadSchema }),
  z.object({ ...frame, kind: z.literal("log"), payload: logPayloadSchema }),
  z.object({ ...frame, kind: z.literal("steps"), payload: stepsPayloadSchema }),
  z.object({
    ...frame,
    // A plan display is built from the created plan; its tool result may have got no handle.
    handle: z.string().nullable(),
    kind: z.literal("plan"),
    payload: planPayloadSchema,
  }),
] as const;

/** A kind this version does not know: forward compatibility; the client shows `fallbackText`. */
const unknownKind = z.object({
  ...frame,
  kind: z.string().refine((k) => !(DISPLAY_KINDS as readonly string[]).includes(k), {
    message: "a known kind must carry its own payload",
  }),
  payload: z.unknown(),
});

export const displayPartSchema = z.union([...known, unknownKind]);
export type DisplayPart = z.infer<typeof displayPartSchema>;

/** The payload of the `data-display` part; its part id is the display's `id`. */
export const displayDataPartSchema = displayPartSchema;

/** The `show` operation's input: strict, so a call carrying any data of its own is invalid. */
export const showInputSchema = z.strictObject({
  handle: z.string().min(1).describe("The handle of a tool result, for example S1."),
  kind: z
    .enum(SHOWABLE_KINDS)
    .optional()
    .describe("table, entity, log, chart, stat, diff or diagram; default per tool."),
  caption: z.string().max(200).optional().describe("A short title for the block."),
  columns: z
    .array(z.string().min(1))
    .max(32)
    .optional()
    .describe("Table only: column keys of the result's rows, in order."),
  filter: z
    .record(z.string(), scalarSchema)
    .optional()
    .describe("Table only: keep rows whose fields equal these values."),
  against: z
    .string()
    .min(1)
    .optional()
    .describe("Diff only: the handle of an earlier result of the same tool to compare with."),
});
export type ShowInput = z.infer<typeof showInputSchema>;
