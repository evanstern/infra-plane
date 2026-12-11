// check.silent (spec 045, SPEC 6.2): a check that has stopped reporting, so it cannot say anything
// is wrong. This week; the next action opens the check in the Health report.
import type { InboxKind } from "../types.js";
import { checkHref, checkItems } from "./check-common.js";

export const checkSilent: InboxKind = {
  id: "check.silent",
  group: "this-week",
  collect: (ctx) =>
    checkItems(ctx, {
      kind: "check.silent",
      group: "this-week",
      state: "silent",
      title: "Check {check} has gone silent",
      rankReason: "This week: the check {check} has stopped reporting, so it cannot warn you.",
      action: (_page, check) => ({ label: "Open the check", href: checkHref(check.id) }),
    }),
};
