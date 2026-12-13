// Assist profiles on the wire (spec 042, ADR-0025): the profile ids, the strict context each view
// sends (ids only, never facts), the UI intents the model may ask the page to perform, the turn
// request that carries them, and the panel's view of a profile. Zod only (ADR-0021).
import { z } from "zod";
import { NAVIGABLE_ENTITY_KINDS } from "./app-pages.js";
import { subjectKeySchema } from "./backups.js";
import { dependencyEntityKeySchema } from "./dependencies.js";
import { inboxItemIdSchema } from "./inbox.js";
import { planActionSchema, planIdSchema, vmidSchema } from "./plans.js";
import { entityKeySchema, timelineKindSchema } from "./timeline.js";

/** Views that have a profile. A route with none gets `base`. */
export const ASSIST_PROFILE_IDS = [
  "base",
  "inbox",
  "inbox.item",
  "estate.vm",
  "estate.engines",
  "estate.engine",
  "estate.changes",
  "estate.drift",
  "secrets",
  "estate.map",
  "estate.report.backups",
  "plans.plan",
  "timeline",
] as const;
export const assistProfileIdSchema = z.enum(ASSIST_PROFILE_IDS);
export type AssistProfileId = z.infer<typeof assistProfileIdSchema>;

/** Tools a turn may offer the model (ADR-0025 decision 5, "about 15"). */
export const ASSIST_TOOL_LIMIT = 15;

/**
 * The context each profile accepts, as ids. A key outside the schema is rejected (strict), so a
 * browser cannot smuggle facts into the turn; the server reads the facts again through ports.
 */
export const assistContextSchemas = {
  base: z.object({}).strict(),
  inbox: z.object({ itemId: inboxItemIdSchema.optional() }).strict(),
  "inbox.item": z.object({ itemId: inboxItemIdSchema }).strict(),
  "estate.vm": z.object({ vmid: vmidSchema }).strict(),
  "estate.engines": z.object({}).strict(),
  "estate.engine": z.object({ engine: z.string().min(1).max(100) }).strict(),
  "estate.changes": z.object({ entity: entityKeySchema }).strict(),
  "estate.drift": z.object({}).strict(),
  secrets: z.object({}).strict(),
  "estate.map": z.object({ entity: dependencyEntityKeySchema.optional() }).strict(),
  "estate.report.backups": z.object({ key: subjectKeySchema.optional() }).strict(),
  "plans.plan": z.object({ planId: planIdSchema }).strict(),
  timeline: z
    .object({
      entity: entityKeySchema.optional(),
      kinds: z.array(timelineKindSchema).max(8).optional(),
    })
    .strict(),
} as const satisfies Record<AssistProfileId, z.ZodType>;

export type AssistContext<P extends AssistProfileId = AssistProfileId> = z.infer<
  (typeof assistContextSchemas)[P]
>;

/** The turn fields a view adds to the question (POST /api/qa/turns). */
export const assistTurnFieldsSchema = z.object({
  /** Absent: `base`. */
  profileId: assistProfileIdSchema.optional(),
  /** Validated against the profile's own schema by the server; absent: no context. */
  context: z.record(z.string(), z.unknown()).optional(),
  /** "Leave this view out": base context, the view's tools stay (SPEC 11.5). */
  leftOut: z.boolean().optional(),
});
export type AssistTurnFields = z.infer<typeof assistTurnFieldsSchema>;

// ---- UI intents (ADR-0025 decision 8, SPEC 11.9) ----

export const UI_INTENTS = ["select", "filter", "highlight", "navigate", "group", "sort"] as const;
export const uiIntentSchema = z.enum(UI_INTENTS);
export type UiIntent = z.infer<typeof uiIntentSchema>;

const refId = z.string().min(1).max(200);
const fieldName = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z][A-Za-z0-9._-]*$/);
/** An app path: starts with one slash, never a scheme or a protocol-relative URL. */
const appPath = z
  .string()
  .min(1)
  .max(300)
  .regex(/^\/(?!\/)[A-Za-z0-9._~\-/?=&%#:+,@]*$/, "an app path starting with one /");

/** The strict input of each intent; an unknown key is invalid input. */
export const uiIntentInputSchemas = {
  select: z.object({ ids: z.array(refId).min(1).max(20) }).strict(),
  filter: z
    .object({
      field: fieldName,
      value: z.union([z.string().max(200), z.number(), z.boolean()]),
    })
    .strict(),
  highlight: z.object({ ids: z.array(refId).min(1).max(20) }).strict(),
  navigate: z
    .object({
      to: appPath.optional(),
      entity: z
        .object({
          kind: z.enum(NAVIGABLE_ENTITY_KINDS),
          key: z.string().min(1).max(200),
          tab: z.string().min(1).max(40).optional(),
        })
        .strict()
        .optional(),
    })
    .strict()
    .refine((v) => (v.to === undefined) !== (v.entity === undefined), {
      message: "give exactly one of `to` and `entity`",
    }),
  group: z.object({ by: fieldName }).strict(),
  sort: z.object({ by: fieldName, direction: z.enum(["asc", "desc"]).optional() }).strict(),
} as const satisfies Record<UiIntent, z.ZodType>;

/** What the browser receives for `navigate`: the resolved path, never the entity form. */
export const uiNavigateResolvedSchema = z.object({ to: appPath }).strict();

/** The `data-ui-intent` part: one validated intent for the browser to apply if the view declares it. */
export const uiIntentPartSchema = z.discriminatedUnion("intent", [
  z.object({
    callId: z.string(),
    intent: z.literal("select"),
    input: uiIntentInputSchemas.select,
  }),
  z.object({
    callId: z.string(),
    intent: z.literal("filter"),
    input: uiIntentInputSchemas.filter,
  }),
  z.object({
    callId: z.string(),
    intent: z.literal("highlight"),
    input: uiIntentInputSchemas.highlight,
  }),
  z.object({
    callId: z.string(),
    intent: z.literal("navigate"),
    input: uiNavigateResolvedSchema,
  }),
  z.object({
    callId: z.string(),
    intent: z.literal("group"),
    input: uiIntentInputSchemas.group,
  }),
  z.object({
    callId: z.string(),
    intent: z.literal("sort"),
    input: uiIntentInputSchemas.sort,
  }),
]);
export type UiIntentPart = z.infer<typeof uiIntentPartSchema>;

// ---- The panel's view of a profile: GET /api/assist/profiles/:id ----

export const assistEffectSchema = z.enum(["read", "ui", "record", "change", "run"]);
export type AssistEffect = z.infer<typeof assistEffectSchema>;

export const assistProfileViewSchema = z.object({
  id: assistProfileIdSchema,
  name: z.string(),
  /** The view's tools first, then the base set, then its writes; the profile's whole list. */
  tools: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      effect: assistEffectSchema,
      /** "run" for a tool that starts an agent run: the panel shows the "starts a run" mark. */
      mark: z.literal("run").optional(),
      /** False for a tool the 15-tool limit leaves out of a turn. */
      inTurn: z.boolean(),
      /** A pass-through tool's server name (spec 078 D8): the panel groups these under it. */
      server: z.string().optional(),
    }),
  ),
  /** Plan kinds `plan_change` may propose here; empty when the view proposes none. */
  planKinds: z.array(planActionSchema),
  /** The tools listed (the count the context bar shows). */
  count: z.number().int(),
  /** Tools a turn sees at most. */
  limit: z.number().int(),
  preamble: z.string(),
  /** The one-sentence limit the profile states, when it has one. */
  limitSentence: z.string().optional(),
  suggestions: z.array(z.object({ prompt: z.string(), effect: assistEffectSchema })),
  intents: z.array(uiIntentSchema),
  /**
   * False when the model behind the tools role cannot call tools (spec 122, SPEC 11.14): the panel
   * answers by retrieve-then-answer and the context bar says tools are not available. Absent: yes.
   */
  toolsAvailable: z.boolean().optional(),
});
export type AssistProfileView = z.infer<typeof assistProfileViewSchema>;

/** `:id` of GET /api/assist/profiles/:id. */
export const assistProfileParamSchema = z.object({ id: assistProfileIdSchema });
