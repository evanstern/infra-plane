// The Inbox (spec 034 D5). Operator session only; mounted under /api, so every POST also passes
// the CSRF check. Every call writes one audit entry through `audited`.
//
// GET  /api/inbox[?entity=<kind>:<id>] → 200 inboxListSchema       (inbox.list)
//      With `entity`, only the shown items about that entity (spec 142, "Needs you"); hidden
//      items are left out and the counts follow.
// GET  /api/inbox/quiet             → 200 inboxQuietSchema         (inbox.quiet)
// GET  /api/inbox/:item             → 200 inboxItemResponseSchema  (inbox.item)
// POST /api/inbox/:item/snooze      { reason, until } → 200 inboxItemResponseSchema (inbox.snooze)
// POST /api/inbox/:item/dismiss     { reason }        → 200 inboxItemResponseSchema (inbox.dismiss)
// POST /api/inbox/:item/undo        {}                → 200 inboxItemResponseSchema (inbox.undo)
//
// `:item` is a URL-encoded item id (`<kind>:<subject>`). Unknown item → 404 not-found; a missing
// reason, a past or too distant end time, or an undo of a shown item → 400 bad-input. The routes
// call the Inbox service, which the `inbox_*` operations serve to agents too.

import {
  inboxDismissRequestSchema,
  inboxItemParamSchema,
  inboxSnoozeRequestSchema,
} from "@infra-plane/contracts";
import {
  filterInboxList,
  filterInboxListToEntity,
  GateError,
  inboxEntityKey,
  inboxItemDetailJson,
  inboxListJson,
  inboxQuietJson,
} from "@infra-plane/core";
import { Hono } from "hono";
import { allowOf } from "../auth/authorize.js";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";

const itemOf = (c: { req: { param(name: string): string | undefined } }): string =>
  c.req.param("item") ?? "";

export const inboxRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.get("/", (c) => {
    const entity = c.req.query("entity");
    return audited(c, "inbox.list", entity ? { args: { entity } } : {}, async () => {
      const list = await filterInboxList(
        inboxListJson(await c.get("services").inbox.list()),
        allowOf(c),
      );
      return c.json(entity ? filterInboxListToEntity(list, entity) : list);
    });
  });

  // Declared before `/:item`.
  r.get("/quiet", (c) =>
    audited(c, "inbox.quiet", {}, async () =>
      c.json(inboxQuietJson(await c.get("services").inbox.quiet())),
    ),
  );

  r.get("/:item", (c) => {
    const item = itemOf(c);
    return audited(
      c,
      "inbox.item",
      { target: { itemId: item }, args: { itemId: item } },
      async () => {
        parseInput(inboxItemParamSchema, { item });
        const detail = inboxItemDetailJson(await c.get("services").inbox.item(item));
        if (!(await allowOf(c)(inboxEntityKey(detail.item.entity)))) {
          throw new GateError("authz.denied", "read on this item's entity needs a role in scope");
        }
        return c.json(detail);
      },
    );
  });

  r.post("/:item/snooze", async (c) => {
    const item = itemOf(c);
    const body = await readBody(c);
    const sent = asRecord(body);
    const args = { itemId: item, reason: sent.reason, until: sent.until };
    return audited(c, "inbox.snooze", { target: { itemId: item }, args }, async (actor) => {
      parseInput(inboxItemParamSchema, { item });
      const input = parseInput(inboxSnoozeRequestSchema, body);
      return c.json(inboxItemDetailJson(await c.get("services").inbox.snooze(actor, item, input)));
    });
  });

  r.post("/:item/dismiss", async (c) => {
    const item = itemOf(c);
    const body = await readBody(c);
    const args = { itemId: item, reason: asRecord(body).reason };
    return audited(c, "inbox.dismiss", { target: { itemId: item }, args }, async (actor) => {
      parseInput(inboxItemParamSchema, { item });
      const input = parseInput(inboxDismissRequestSchema, body);
      return c.json(inboxItemDetailJson(await c.get("services").inbox.dismiss(actor, item, input)));
    });
  });

  r.post("/:item/undo", (c) => {
    const item = itemOf(c);
    return audited(
      c,
      "inbox.undo",
      { target: { itemId: item }, args: { itemId: item } },
      async (actor) => {
        parseInput(inboxItemParamSchema, { item });
        return c.json(inboxItemDetailJson(await c.get("services").inbox.undo(actor, item)));
      },
    );
  });

  return r;
};
