// Display blocks on the wire (spec 039, ADR-0024). A display part is a kind, a handle and view
// options; the payload is built on the server from a tool result the model named by its handle.
// The model never writes a row, a fact or a line. Zod only (ADR-0021).
import { z } from "zod";
import { actorSchema } from "./actor.js";
import { planActionSchema, planRawChangeSchema, planStatusSchema } from "./plans.js";

/** Kinds phase 1 knows (ADR-0024 decision 3). */
export const DISPLAY_KINDS = ["table", "entity", "log", "steps", "plan"] as const;
export type DisplayKind = (typeof DISPLAY_KINDS)[number];
/** The kinds a `show` call can ask for; `steps` is the turn's own tool rows. */
export const SHOWABLE_KINDS = ["table", "entity", "log"] as const;
export type ShowableKind = (typeof SHOWABLE_KINDS)[number];

/** Limits (ADR-0024 decision 4, SPEC section 11.11). */
export const TABLE_MAX_ROWS = 200;
export const LOG_MAX_LINES = 500;
export const ENTITY_MAX_FACTS = 8;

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
};
export const planPayloadSchema = z.discriminatedUnion("variant", [
  z.object({
    variant: z.literal("full"),
    ...planCommon,
    expectedResult: z.string(),
    steps: z.array(z.object({ index: z.number(), kind: planActionSchema })),
    expiresAt: z.string(),
    proposedBy: actorSchema,
    via: z.literal("assistant"),
    rawChange: planRawChangeSchema,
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
  kind: z.enum(SHOWABLE_KINDS).optional().describe("table, entity or log; default per tool."),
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
});
export type ShowInput = z.infer<typeof showInputSchema>;
