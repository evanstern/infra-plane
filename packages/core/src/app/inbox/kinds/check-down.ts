// check.down (spec 045, SPEC 6.2): a check that is down. Cannot wait; the next action opens the
// entity's Health tab. A check with no page to open (unplaced, or on a runtime host with no VM)
// opens its row in the Health report instead. Incidents do not exist yet (TASK-70), so every down
// check is its own item.

import type { InboxKind } from "../types.js";
import { openAlertGroups } from "./alert-group.js";
import { checkHref, checkItems } from "./check-common.js";

export const checkDown: InboxKind = {
  id: "check.down",
  group: "cannot-wait",
  // A check that is a member of an open alert group is shown by that group's item (spec 059).
  collect: async (ctx) => {
    const grouped = new Set((await openAlertGroups(ctx.store)).flatMap((g) => g.memberChecks));
    const health = ctx.health
      ? { ...ctx.health, checks: ctx.health.checks.filter((c) => !grouped.has(c.id)) }
      : undefined;
    return checkItems(health ? { ...ctx, health } : ctx, {
      kind: "check.down",
      group: "cannot-wait",
      state: "down",
      title: "Check {check} is down",
      rankReason: "Cannot wait: the check {check} is failing and nothing has recovered it.",
      action: (page, check) =>
        page
          ? { label: "Open the Health tab", href: `${page.href}/health` }
          : { label: "Open the check", href: checkHref(check.id) },
    });
  },
};
