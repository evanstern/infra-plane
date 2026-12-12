// drill.leftover (spec 049 D7): a throwaway restore-drill target left behind, because a drill's
// teardown failed or the adapter's pool still holds a marked target no drill is using. Cannot wait:
// the target holds a copy of a backup and a VM id from the pool. The action opens the plan flow for
// a `drill.cleanup` plan against that target; the operator approves it like any plan.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { CollectContext, InboxKind } from "../types.js";

export const drillCleanupHref = (targetId: string): string =>
  `/plans?new=drill.cleanup&targetId=${encodeURIComponent(targetId)}`;

export const drillLeftover: InboxKind = {
  id: "drill.leftover",
  group: "cannot-wait",
  collect: (ctx: CollectContext) =>
    (ctx.drillLeftovers ?? []).map(
      (l): InboxItem => ({
        id: `drill.leftover:${l.targetId}`,
        kind: "drill.leftover",
        group: "cannot-wait",
        pill: { family: "Step", state: "failed" },
        title: `A drill ${l.source === "archive" ? "folder" : "VM"} was left behind: ${l.label}`,
        entity: {
          kind: "drill-target",
          id: l.targetId,
          name: l.label,
          href: l.planId ? `/plans/${encodeURIComponent(l.planId)}` : "/estate/reports/backups",
        },
        since: l.at,
        sinceWord: "left",
        deadline: null,
        rankReason: `Cannot wait: a restore drill left ${l.label} ${l.source === "archive" ? "on the drill host" : "in the drill pool"}, and it holds a copy of a backup.`,
        fingerprint: fingerprintOf(["drill.leftover", l.targetId, l.planId]),
        action: { label: "Plan a drill clean-up", href: drillCleanupHref(l.targetId) },
        secondary: l.planId
          ? { label: "Open the drill plan", href: `/plans/${encodeURIComponent(l.planId)}` }
          : null,
        evidence: [
          {
            fact: l.planId
              ? `The teardown step of drill plan ${l.planId} failed`
              : "The drill pool holds a marked target that no drill is using",
            source: "drills",
            at: l.at ?? ctx.now,
            stale: false,
          },
        ],
        report: { label: "Plans", href: "/plans" },
        note: null,
      }),
    ),
};
