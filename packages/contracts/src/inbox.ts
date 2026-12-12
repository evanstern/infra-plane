// The Inbox on the wire (spec 034): the ranked list, one item with its evidence, the Quiet panel,
// and the snooze, dismiss and undo requests.
import { z } from "zod";
import { actorSchema } from "./actor.js";
import { chartPayloadSchema } from "./display.js";
import { driftEvidenceKindSchema } from "./drift.js";

export const INBOX_GROUPS = ["cannot-wait", "this-week", "when-you-can"] as const;
export const inboxGroupSchema = z.enum(INBOX_GROUPS);
export type InboxGroupView = z.infer<typeof inboxGroupSchema>;

export const INBOX_REASON_MAX = 500;

export const inboxPillSchema = z.object({ family: z.string(), state: z.string() });
export type InboxPillView = z.infer<typeof inboxPillSchema>;

export const inboxLinkSchema = z.object({ label: z.string(), href: z.string() });
export type InboxLinkView = z.infer<typeof inboxLinkSchema>;

export const evidenceRowSchema = z.object({
  fact: z.string(),
  /** Where the fact came from, for example "backups: archive-example-01". */
  source: z.string(),
  at: z.string(),
  /** The fact is past its freshness limit. */
  stale: z.boolean(),
  /** For `drift.detected` (spec 073): which kind of evidence the row is. Absent on other kinds. */
  kind: driftEvidenceKindSchema.optional(),
});
export type EvidenceRowView = z.infer<typeof evidenceRowSchema>;

export const inboxItemSchema = z.object({
  /** `<kind>:<subject>`. */
  id: z.string(),
  kind: z.string(),
  group: inboxGroupSchema,
  pill: inboxPillSchema,
  title: z.string(),
  entity: z.object({ kind: z.string(), id: z.string(), name: z.string(), href: z.string() }),
  /** When the fact began; null when no time is known. */
  since: z.string().nullable(),
  /** What the time means: waiting, past the limit, failed. */
  sinceWord: z.string(),
  deadline: z.string().nullable(),
  rankReason: z.string(),
  fingerprint: z.string(),
  action: inboxLinkSchema,
  secondary: inboxLinkSchema.nullable(),
  evidence: z.array(evidenceRowSchema),
  report: inboxLinkSchema,
  /** What the product cannot do yet, if anything. */
  note: z.string().nullable(),
  /** The item's body, for a kind that has one (spec 060: the chart of `storage.will-fill`). */
  body: z.object({ kind: z.literal("chart"), chart: chartPayloadSchema }).optional(),
});
export type InboxItemView = z.infer<typeof inboxItemSchema>;

export const activeDispositionSchema = z.object({
  kind: z.enum(["snooze", "dismiss"]),
  reason: z.string(),
  /** The end of a snooze; null for a dismissal. */
  until: z.string().nullable(),
  at: z.string(),
  actor: actorSchema,
});
export type ActiveDispositionView = z.infer<typeof activeDispositionSchema>;

export const hiddenItemSchema = z.object({
  item: inboxItemSchema,
  disposition: activeDispositionSchema,
});
export type HiddenItemView = z.infer<typeof hiddenItemSchema>;

export const inboxCountsSchema = z.object({
  total: z.number().int(),
  "cannot-wait": z.number().int(),
  "this-week": z.number().int(),
  "when-you-can": z.number().int(),
});
export type InboxCountsView = z.infer<typeof inboxCountsSchema>;

/** GET /api/inbox and the `inbox_list` tool. */
export const inboxListSchema = z.object({
  /** All three groups in order; a group may hold no items. */
  groups: z.array(z.object({ group: inboxGroupSchema, items: z.array(inboxItemSchema) })),
  /** Items shown: not snoozed, not dismissed. */
  counts: inboxCountsSchema,
  hidden: z.object({
    snoozed: z.array(hiddenItemSchema),
    dismissed: z.array(hiddenItemSchema),
    dismissedThisWeek: z.number().int(),
  }),
});
export type InboxListView = z.infer<typeof inboxListSchema>;

/** GET /api/inbox/:item, the answer to snooze, dismiss and undo, and the `inbox_item` tool. */
export const inboxItemResponseSchema = z.object({
  item: inboxItemSchema,
  /** The snooze or dismissal in force; null when the item is shown. */
  disposition: activeDispositionSchema.nullable(),
});
export type InboxItemResponseView = z.infer<typeof inboxItemResponseSchema>;

const QUIET_SOURCE_STATES = ["up", "down", "silent"] as const;

/** GET /api/inbox/quiet. */
export const inboxQuietSchema = z.object({
  lines: z.array(
    z.object({
      pill: inboxPillSchema,
      count: z.number().int(),
      text: z.string(),
      href: z.string(),
    }),
  ),
  sources: z.array(
    z.object({
      name: z.string(),
      kind: z.enum(["hypervisor", "archive"]),
      reads: z.enum(["inventory", "backups"]),
      label: z.string(),
      check: z.enum(QUIET_SOURCE_STATES),
      lastReadAt: z.string().nullable(),
      reason: z.string().nullable(),
    }),
  ),
  reporting: z.object({ up: z.number().int(), total: z.number().int() }),
  rule: z.string(),
});
export type InboxQuietView = z.infer<typeof inboxQuietSchema>;

/** The `:item` path parameter; the id carries colons, so it is URL-encoded. */
export const inboxItemIdSchema = z.string().min(1).max(400);
export const inboxItemParamSchema = z.object({ item: inboxItemIdSchema });

const reasonSchema = z.string().trim().min(1).max(INBOX_REASON_MAX);

/** POST /api/inbox/:item/snooze. The end time is in the future and within 90 days (the service checks). */
export const inboxSnoozeRequestSchema = z.object({
  reason: reasonSchema,
  until: z.iso.datetime(),
});
export type InboxSnoozeRequest = z.infer<typeof inboxSnoozeRequestSchema>;

/** POST /api/inbox/:item/dismiss. */
export const inboxDismissRequestSchema = z.object({ reason: reasonSchema });
export type InboxDismissRequest = z.infer<typeof inboxDismissRequestSchema>;
