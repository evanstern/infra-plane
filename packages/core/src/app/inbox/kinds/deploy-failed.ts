// deploy.failed (spec 058, FR-007): the latest deploy of a stack failed. Cannot wait: the stack may
// be half deployed. The evidence is the runner's last events; the action opens the deploy's plan
// page, where a rollback is one press. A later successful deploy of the stack clears the item.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { CollectContext, InboxKind } from "../types.js";

export const deployFailed: InboxKind = {
  id: "deploy.failed",
  group: "cannot-wait",
  collect: (ctx: CollectContext) =>
    (ctx.failedDeploys ?? []).map((d): InboxItem => {
      const key = `${d.host}/${d.stack}`;
      const at = new Date(d.finishedAt ?? d.startedAt);
      const plan = `/plans/${encodeURIComponent(d.planId)}`;
      return {
        id: `deploy.failed:${key}`,
        kind: "deploy.failed",
        group: "cannot-wait",
        pill: { family: "Step", state: "failed" },
        title: `${d.kind === "rollback" ? "Rollback" : "Deploy"} of ${d.stack} failed`,
        entity: {
          kind: "stack",
          id: key,
          name: d.stack,
          href: `/estate/stacks/${encodeURIComponent(key)}`,
        },
        since: at,
        sinceWord: "failed",
        deadline: null,
        rankReason: `Cannot wait: the last deploy of ${d.stack} on ${d.host} failed, so the stack may be half deployed.`,
        fingerprint: fingerprintOf(["deploy.failed", d.id]),
        action: { label: "Open the deploy plan", href: plan },
        secondary: { label: "Open the stack", href: `/estate/stacks/${encodeURIComponent(key)}` },
        evidence:
          d.lastEvents.length === 0
            ? [
                {
                  fact: `The runner ${d.runnerId} reported no events before it failed`,
                  source: `deploy: ${d.runnerId}`,
                  at,
                  stale: false,
                },
              ]
            : d.lastEvents.map((e) => ({
                fact: e.text,
                source: `deploy: ${d.runnerId}`,
                at: new Date(e.at),
                stale: false,
              })),
        report: { label: "Plans", href: "/plans" },
        note: null,
      };
    }),
};
