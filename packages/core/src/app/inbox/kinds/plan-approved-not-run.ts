// plan.approved-not-run (spec 149, decision TASK-158 Q2): a plan the operator approved and nothing
// has applied. Cannot wait, because the approval lapses. It is derived from plan state: the item
// is there while the plan's effective status is `approved` and goes the moment the plan is
// applying or applied, rejected, invalid, or past its expiry. Nothing is written to make it appear
// or leave. The Inbox pane shows the plan block, whose Run now applies the plan.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import { effectiveStatus, planTargetName } from "../../../domain/plan.js";
import type { InboxKind } from "../types.js";
import { planEntity } from "./plan-pending.js";

const hhmm = (iso: string): string => `${new Date(iso).toISOString().slice(11, 16)} UTC`;

export const planApprovedNotRun: InboxKind = {
  id: "plan.approved-not-run",
  group: "cannot-wait",
  collect: ({ approvedPlans, now }) =>
    (approvedPlans ?? [])
      .filter((p) => effectiveStatus(p, now) === "approved")
      .map((p): InboxItem => {
        const name = planTargetName(p.target);
        // Approving moves the plan's updatedAt; nothing else touches an approved plan before it runs.
        const approvedAt = new Date(p.updatedAt);
        return {
          id: `plan.approved-not-run:${p.id}`,
          kind: "plan.approved-not-run",
          group: "cannot-wait",
          pill: { family: "Plan", state: "approved" },
          title: `Approved, not run: ${p.brief?.title ?? `${p.action} on ${name}`}`,
          entity: planEntity(p, name),
          since: approvedAt,
          sinceWord: "approved, not run yet",
          deadline: new Date(p.expiresAt),
          rankReason: `Cannot wait: a plan was approved and has not run, and the approval lapses at ${hhmm(p.expiresAt)}.`,
          fingerprint: fingerprintOf([p.id, p.status]),
          action: { label: "Run it", href: `/plans/${encodeURIComponent(p.id)}` },
          secondary: null,
          evidence: [
            {
              fact: `Plan ${p.action} on ${name} is approved and has not run`,
              source: "plans",
              at: approvedAt,
              stale: false,
            },
            {
              fact: `Expected result: ${p.expectedResult}`,
              source: "plans",
              at: approvedAt,
              stale: false,
            },
            {
              fact: `The approval lapses at ${p.expiresAt}`,
              source: "plans",
              at: approvedAt,
              stale: false,
            },
          ],
          report: { label: "Plans", href: "/plans" },
          note: null,
        };
      }),
};
