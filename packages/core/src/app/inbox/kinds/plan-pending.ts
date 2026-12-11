// plan.pending (D2): a plan waiting for approval. Cannot wait; the next action opens the plan
// page. The Inbox never approves.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import { effectiveStatus } from "../../../domain/plan.js";
import type { InboxKind } from "../types.js";

const hhmm = (iso: string): string => {
  const d = new Date(iso);
  return `${d.toISOString().slice(11, 16)} UTC`;
};

export const planPending: InboxKind = {
  id: "plan.pending",
  group: "cannot-wait",
  collect: ({ pendingPlans, now }) =>
    pendingPlans
      .filter((p) => effectiveStatus(p, now) === "pending")
      .map((p): InboxItem => {
        const created = p.createdAt instanceof Date ? p.createdAt : new Date(p.createdAt);
        return {
          id: `plan.pending:${p.id}`,
          kind: "plan.pending",
          group: "cannot-wait",
          pill: { family: "Plan", state: "pending" },
          title: `${p.action} on ${p.target.name}: plan waiting for approval`,
          entity: {
            kind: "vm",
            id: String(p.target.vmid),
            name: p.target.name,
            href: `/estate/vms/${p.target.vmid}`,
          },
          since: created,
          sinceWord: "waiting",
          deadline: new Date(p.expiresAt),
          rankReason: `Cannot wait: a plan is waiting for approval and expires at ${hhmm(p.expiresAt)}.`,
          fingerprint: fingerprintOf([p.id, p.status]),
          action: { label: "Review and approve", href: `/plans/${encodeURIComponent(p.id)}` },
          secondary: null,
          evidence: [
            {
              fact: `Plan ${p.action} on ${p.target.name} is pending approval`,
              source: "plans",
              at: created,
              stale: false,
            },
            {
              fact: `Expected result: ${p.expectedResult}`,
              source: "plans",
              at: created,
              stale: false,
            },
            {
              fact: `The plan expires at ${p.expiresAt}`,
              source: "plans",
              at: created,
              stale: false,
            },
          ],
          report: { label: "Plans", href: "/plans" },
          note: null,
        };
      }),
};
