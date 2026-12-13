// Operations for the Inbox (spec 034 D5): two reads and three record writes. A write changes only
// infra-plane's own `inbox-disposition` records, never an external system, so none is a plan.
// A GateError becomes an OperationRefusal, so the audit wrapper records it as `refused`.

import {
  inboxDismissRequestSchema,
  inboxItemIdSchema,
  inboxSnoozeRequestSchema,
} from "@infra-plane/contracts";
import { z } from "zod";
import { isGateError } from "../../domain/plan.js";
import { filterInboxList } from "../authz/filters.js";
import { inboxItemDetailJson, inboxListJson } from "../inbox/views.js";
import { defineOperation } from "./registry.js";
import { type OperationContext, type RecordPreview, refusalOf } from "./types.js";

const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;
const itemId = inboxItemIdSchema.describe("The item id, <kind>:<subject>, as inbox_list shows it.");

const gated = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isGateError(err)) throw refusalOf(err);
    throw err;
  }
};

/**
 * The preview of an inbox write (spec 040): the one `inbox-disposition` record it would write,
 * read from the item as it is now. Read-only; an unknown item is a not-found refusal.
 */
const dispositionPreview = async (
  { services }: OperationContext,
  id: string,
  summary: (title: string) => string,
  reasonRequired: boolean,
): Promise<RecordPreview> => {
  const { item, disposition } = await gated(() => services.inbox.item(id));
  return {
    summary: summary(item.title),
    reasonRequired,
    records: [
      {
        kind: "inbox-disposition",
        id,
        label: item.title,
        state: disposition?.kind ?? "shown",
      },
    ],
  };
};

export const inboxList = defineOperation({
  id: "inbox_list",
  description:
    "Lists what needs the operator: items ranked in three groups (cannot-wait, this-week, " +
    "when-you-can), oldest first within a group, with counts and a summary of snoozed and " +
    "dismissed items. Each item names its pill, entity, next action and the reason for its rank.",
  input: z.object({}),
  effect: "read",
  hints: READ_ONLY,
  scopeFilter: async (r, allow) =>
    ({
      ...(await filterInboxList(r as unknown as Parameters<typeof filterInboxList>[0], allow)),
    }) as Record<string, unknown>,
  run: async ({ services }) => ({ ...inboxListJson(await gated(() => services.inbox.list())) }),
});

export const inboxItem = defineOperation({
  id: "inbox_item",
  description:
    "Reads one inbox item with its evidence rows (each with its source and age), its rank " +
    "reason, and the snooze or dismissal in force if any.",
  input: z.object({ itemId }),
  effect: "read",
  hints: READ_ONLY,
  audit: { target: (a) => ({ itemId: a.itemId }) },
  evidence: { target: (a) => `item ${a.itemId}` },
  run: async ({ services }, { itemId: id }) => ({
    ...inboxItemDetailJson(await gated(() => services.inbox.item(id))),
  }),
});

export const inboxSnooze = defineOperation({
  id: "inbox_snooze",
  description:
    "Hides an inbox item until an end time (within 90 days) and records why. The item returns " +
    "to its group at the end time. Writes only infra-plane's own record.",
  input: inboxSnoozeRequestSchema.extend({ itemId }),
  effect: "record",
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: (a) => ({ itemId: a.itemId }) },
  preview: (ctx, a) =>
    dispositionPreview(ctx, a.itemId, (title) => `Snooze ${title} until ${a.until}`, true),
  inverse: { operation: "inbox_undo", input: (a) => ({ itemId: a.itemId }) },
  run: async ({ services, actor }, { itemId: id, reason, until }) => ({
    ...inboxItemDetailJson(await gated(() => services.inbox.snooze(actor, id, { reason, until }))),
  }),
});

export const inboxDismiss = defineOperation({
  id: "inbox_dismiss",
  description:
    "Hides an inbox item and records why. The item returns if the facts it rests on change. " +
    "Writes only infra-plane's own record.",
  input: inboxDismissRequestSchema.extend({ itemId }),
  effect: "record",
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: { target: (a) => ({ itemId: a.itemId }) },
  preview: (ctx, a) => dispositionPreview(ctx, a.itemId, (title) => `Dismiss ${title}`, true),
  inverse: { operation: "inbox_undo", input: (a) => ({ itemId: a.itemId }) },
  run: async ({ services, actor }, { itemId: id, reason }) => ({
    ...inboxItemDetailJson(await gated(() => services.inbox.dismiss(actor, id, { reason }))),
  }),
});

export const inboxUndo = defineOperation({
  id: "inbox_undo",
  description:
    "Returns a snoozed or dismissed inbox item to its group. Refused when the item is not " +
    "snoozed or dismissed.",
  input: z.object({ itemId }),
  effect: "record",
  hints: { readOnly: false, destructive: false, idempotent: true },
  audit: { target: (a) => ({ itemId: a.itemId }) },
  preview: (ctx, a) =>
    dispositionPreview(ctx, a.itemId, (title) => `Return ${title} to its group`, false),
  run: async ({ services, actor }, { itemId: id }) => ({
    ...inboxItemDetailJson(await gated(() => services.inbox.undo(actor, id))),
  }),
});
