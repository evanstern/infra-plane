// run.waiting (spec 052 D7): an agent run held in input-required, usually on a plan. This week:
// the run is paused, not failing. The action opens the plan page when the run waits on a plan,
// else the run page. The item goes away by itself when the run resumes or ends.
import { fingerprintOf, type InboxItem } from "../../../domain/inbox.js";
import type { InboxKind } from "../types.js";

const TITLE_MAX = 80;

const short = (text: string): string => {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > TITLE_MAX ? `${one.slice(0, TITLE_MAX - 1)}…` : one;
};

const asDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

export const runWaiting: InboxKind = {
  id: "run.waiting",
  group: "this-week",
  collect: ({ waitingRuns }) =>
    (waitingRuns ?? [])
      .filter((r) => r.state === "input-required")
      .map((r): InboxItem => {
        const runHref = `/agents/runs/${encodeURIComponent(r.id)}`;
        const planId = r.waitingOnPlanId;
        const since = asDate(r.updatedAt);
        return {
          id: `run.waiting:${r.id}`,
          kind: "run.waiting",
          group: "this-week",
          pill: { family: "Run", state: "input-required" },
          title: planId
            ? `Run waits on plan approval: ${short(r.task)}`
            : `Run needs input: ${short(r.task)}`,
          entity: { kind: "run", id: r.id, name: short(r.task), href: runHref },
          since,
          sinceWord: "waiting",
          deadline: null,
          rankReason: planId
            ? "This week: an agent run is paused until its plan is decided."
            : "This week: an agent run is paused and needs input.",
          fingerprint: fingerprintOf([r.id, r.state, planId]),
          action: planId
            ? { label: "Review the plan", href: `/plans/${encodeURIComponent(planId)}` }
            : { label: "Open the run", href: runHref },
          secondary: planId ? { label: "Open the run", href: runHref } : null,
          evidence: [
            {
              fact: planId
                ? `Run on ${r.runtimeName} proposed plan ${planId} and is held in input-required`
                : `Run on ${r.runtimeName} is in input-required`,
              source: "agent runs",
              at: since,
              stale: false,
            },
            {
              fact: `Asked: ${short(r.task)}`,
              source: "agent runs",
              at: asDate(r.createdAt),
              stale: false,
            },
          ],
          report: { label: "Automation", href: "/agents" },
          note: null,
        };
      }),
};
