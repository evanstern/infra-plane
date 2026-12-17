// Plans and record writes inside an answer (spec 040): the pure parts. A plan block is built from
// the payload the stream carried; the plan as it stands now is read from the plan endpoint, so a
// reloaded answer shows the status and the approval the plan has today, not the ones it had then.
import type { PlanPayload } from "@infra-plane/contracts";
import type { PlanBlockCurrent } from "@infra-plane/ui/components/ds/plan-block";
import type { PlanDetail } from "./api";

type PlanFull = Extract<PlanPayload, { variant: "full" }>;

/** What the block shows of a plan the page has read. */
export type PlanNow = PlanBlockCurrent;

export const planNow = (d: PlanDetail): PlanNow => ({
  status: d.status,
  version: d.version,
  approval: d.approval,
  steps: d.steps,
  outcome: d.outcome,
  outcomeMessage: d.outcomeMessage,
  ...(d.brief ? { brief: d.brief } : {}),
  ...(d.rawChange ? { rawChange: d.rawChange } : {}),
});

/** The full block of a plan the turn showed as a row, from the plan the page has read. */
export function fullFromDetail(title: string, planPath: string, d: PlanDetail): PlanFull {
  return {
    variant: "full",
    planId: d.id,
    version: d.version,
    status: d.status,
    action: d.action,
    title,
    target:
      d.target.kind === "workload"
        ? { vmid: d.target.vmid, name: d.target.workloadName, node: null }
        : d.target.kind === "stack"
          ? { vmid: null, name: d.target.stack, node: null }
          : d.target.kind === "mount"
            ? { vmid: d.target.vmid, name: d.target.name, node: null }
            : d.target.kind === "drill" ||
                d.target.kind === "network" ||
                d.target.kind === "iac" ||
                d.target.kind === "ext" ||
                d.target.kind === "host-command" ||
                d.target.kind === "cert-renewal" ||
                d.target.kind === "discovery"
              ? { vmid: null, name: d.target.name, node: null }
              : { vmid: d.target.vmid, name: d.target.name, node: d.target.node },
    destructive: d.destructive,
    planPath,
    expectedResult: d.expectedResult,
    steps: d.steps.map((s) => ({ index: s.index, kind: s.kind })),
    expiresAt: d.expiresAt,
    proposedBy: d.requestedBy,
    via: "assistant",
    rawChange: d.rawChange ?? {
      action: d.action,
      params: d.params,
      steps: d.steps.map((s) => ({ index: s.index, kind: s.kind, params: s.params })),
    },
    ...(d.brief ? { brief: d.brief } : {}),
  };
}

/** The plan ids a turn's displays name, in order, each once. Compact blocks hold no decision. */
export function readablePlanIds(
  displays: readonly { kind: string; payload: unknown }[] | undefined,
): string[] {
  const ids: string[] = [];
  for (const d of displays ?? []) {
    if (d.kind !== "plan") continue;
    const p = d.payload as { planId?: unknown; variant?: unknown } | null;
    if (p && typeof p.planId === "string" && p.variant !== "compact" && !ids.includes(p.planId)) {
      ids.push(p.planId);
    }
  }
  return ids;
}

/** The sentence under a block when a decision was refused because the plan moved on. */
export const PLAN_MOVED =
  "This plan changed while you were reviewing it. Review it again before deciding.";
