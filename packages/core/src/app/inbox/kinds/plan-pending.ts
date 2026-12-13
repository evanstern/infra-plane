// plan.pending (D2): a plan waiting for approval. Cannot wait; the next action opens the plan
// page. The Inbox never approves.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import { effectiveStatus, planTargetName } from "../../../domain/plan.js";
import { planRawChangeLine } from "../../plan-display.js";
import type { InboxKind } from "../types.js";
import { imageEvidence } from "./image-update.js";

const hhmm = (iso: string): string => {
  const d = new Date(iso);
  return `${d.toISOString().slice(11, 16)} UTC`;
};

export const planPending: InboxKind = {
  id: "plan.pending",
  group: "cannot-wait",
  collect: ({ pendingPlans, now, imageUpdatesByPlan }) =>
    pendingPlans
      .filter((p) => effectiveStatus(p, now) === "pending")
      .map((p): InboxItem => {
        const name = planTargetName(p.target);
        const created = p.createdAt instanceof Date ? p.createdAt : new Date(p.createdAt);
        return {
          id: `plan.pending:${p.id}`,
          kind: "plan.pending",
          group: "cannot-wait",
          pill: { family: "Plan", state: "pending" },
          title: `${p.action} on ${name}: plan waiting for approval`,
          entity:
            p.target.kind === "workload"
              ? {
                  kind: "workload",
                  id: p.target.workloadId,
                  name,
                  href: `/estate/stacks/${encodeURIComponent(p.target.stack)}`,
                }
              : p.target.kind === "stack"
                ? {
                    kind: "stack",
                    id: `${p.target.host}/${p.target.stack}`,
                    name,
                    href: `/estate/stacks/${encodeURIComponent(`${p.target.host}/${p.target.stack}`)}`,
                  }
                : p.target.kind === "mount"
                  ? {
                      kind: "share",
                      id: `share:${p.target.share}`,
                      name,
                      href: `/estate/shares/${p.target.share.split("/").map(encodeURIComponent).join("/")}`,
                    }
                  : p.target.kind === "network"
                    ? {
                        kind: "network",
                        id: p.target.instance,
                        name,
                        href: `/plans/${encodeURIComponent(p.id)}`,
                      }
                    : p.target.kind === "iac"
                      ? {
                          kind: "iac-workspace",
                          id: p.target.workspace,
                          name,
                          href: `/plans/${encodeURIComponent(p.id)}`,
                        }
                      : p.target.kind === "drill"
                        ? {
                            kind: "drill-target",
                            id: p.target.targetId,
                            name,
                            href: `/plans/${encodeURIComponent(p.id)}`,
                          }
                        : {
                            kind: "vm",
                            id: String(p.target.vmid),
                            name,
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
              fact: `Plan ${p.action} on ${name} is pending approval`,
              source: "plans",
              at: created,
              stale: false,
            },
            // The change as the stored plan holds it, beside the summary lines (spec 123, I7).
            {
              fact: `Raw change, from the stored plan: ${planRawChangeLine(p)}`,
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
            // An image update this plan's revision carries is evidence here, not a second item.
            ...(imageUpdatesByPlan?.get(p.id) ?? []).flatMap((v) => imageEvidence(v, created)),
          ],
          report: { label: "Plans", href: "/plans" },
          note: null,
        };
      }),
};
