// The plan that would fix the incident, as the shared plan block (TASK-194 D2). The wiring is the
// Inbox pane's (`plan-item-body.tsx`): a decision or a run reads the plan again, and a run polls
// every 2 s until it settles. A destructive plan gets no approve or run control here: the block
// draws its own "Review and approve on the plan page" link, and the callbacks below are inert.
import { PlanBlock } from "@infra-plane/ui/components/ds/plan-block";
import { useEffect, useState } from "react";
import {
  ApiError,
  applyPlan,
  decidePlan,
  gateRefusalText,
  type PlanDetail,
  planPath,
} from "~/lib/api";
import { fullFromDetail, PLAN_MOVED, planNow } from "~/lib/qa-plans";

const message = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");
const stale = (e: unknown) =>
  e instanceof ApiError && (e.code === "stale-version" || e.status === 409);
const noop = (): void => undefined;

export function IncidentPlanBlock({
  detail,
  csrf,
  nowMs,
  reload,
}: {
  detail: PlanDetail;
  csrf: string | null;
  nowMs: number;
  reload: (planId: string) => Promise<void>;
}) {
  const planId = detail.id;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  // A run asked for from here: read again every 2 s until it settles (the apply call returns
  // only when the run ends).
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void reload(planId), 2000);
    return () => clearInterval(timer);
  }, [running, reload, planId]);

  async function decide(decision: "approve" | "reject", version: number) {
    setBusy(true);
    setError(null);
    try {
      await decidePlan(planId, decision, version, csrf);
    } catch (e) {
      if (stale(e)) {
        await reload(planId);
        setError(PLAN_MOVED);
      } else {
        setError(message(e));
      }
      setBusy(false);
      return false;
    }
    await reload(planId);
    setBusy(false);
    return true;
  }

  async function apply() {
    setRunning(true);
    try {
      await applyPlan(planId, csrf);
    } catch (e) {
      setRefusal(gateRefusalText(e));
    } finally {
      setRunning(false);
      await reload(planId);
    }
  }

  async function approveAndRun(version: number) {
    setRefusal(null);
    if (await decide("approve", version)) {
      setBusy(true);
      await apply();
      setBusy(false);
    }
  }

  async function run() {
    setBusy(true);
    setRefusal(null);
    await apply();
    setBusy(false);
  }

  const full = fullFromDetail(
    detail.brief?.title ?? detail.expectedResult,
    planPath(detail.id),
    detail,
  );
  const plan = detail.warnings ? { ...full, warnings: detail.warnings } : full;
  const common = { plan, current: planNow(detail), nowMs, busy, error };

  // `onApprove` and `onReject` are required by the block's props; for a destructive plan the
  // block shows neither, so they are inert and the operator goes to the plan page.
  if (detail.destructive) {
    return (
      <div data-slot="incident-plan-block">
        <PlanBlock {...common} onApprove={noop} onReject={noop} />
      </div>
    );
  }
  return (
    <div data-slot="incident-plan-block">
      <PlanBlock
        {...common}
        onApprove={(v) => void decide("approve", v)}
        onApproveAndRun={(v) => void approveAndRun(v)}
        onRun={() => void run()}
        runRefusal={refusal}
        onReject={() => void decide("reject", detail.version)}
      />
    </div>
  );
}
