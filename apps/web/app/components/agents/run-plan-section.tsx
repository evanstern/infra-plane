import { PlanBlock } from "@infra-plane/ui/components/ds/plan-block";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Hand } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import {
  ApiError,
  applyPlan,
  decidePlan,
  gateRefusalText,
  type PlanDetail,
  planPath,
} from "~/lib/api";
import { fullFromDetail, PLAN_MOVED, planNow } from "~/lib/qa-plans";
import { useNowMs } from "~/lib/use-now";

const message = (e: unknown): string => (e instanceof Error ? e.message : "Unexpected error");

const setFlag = (
  set: React.Dispatch<React.SetStateAction<Record<string, boolean>>>,
  id: string,
  v: boolean,
) => set((p) => ({ ...p, [id]: v }));

/**
 * "It proposes this plan" (spec 155, decision Q1): the shared plan block of the plan a run waits on,
 * with the buttons of its state. The decisions are the same plan API calls the chat block makes:
 * approve (and apply) or reject, sending the version shown. An agent cannot approve; only this page,
 * in the operator's session, does. A destructive plan shows only its link to the plan page.
 */
export function RunPlanSection({
  planIds,
  plans,
  reload,
  onChanged,
  cancel,
}: {
  planIds: readonly string[];
  plans: Record<string, PlanDetail>;
  /** Reads a plan again. */
  reload: (id: string) => Promise<void>;
  /** The run may have moved on (a plan was decided or run): read it again. */
  onChanged: () => void;
  cancel: { busy: boolean; onCancel: () => void } | null;
}) {
  const csrf = useCsrf();
  const nowMs = useNowMs();
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [refusals, setRefusals] = useState<Record<string, string | null>>({});
  const [running, setRunning] = useState<Record<string, boolean>>({});

  const applying = planIds.filter((id) => running[id] === true || plans[id]?.status === "applying");
  const applyingKey = applying.join("|");
  useEffect(() => {
    if (!applyingKey) return;
    const timer = setInterval(() => {
      for (const id of applyingKey.split("|")) void reload(id);
    }, 2000);
    return () => clearInterval(timer);
  }, [applyingKey, reload]);

  const fail = useCallback(
    async (id: string, e: unknown) => {
      if (e instanceof ApiError && (e.code === "stale-version" || e.status === 409)) {
        await reload(id);
        setErrors((p) => ({ ...p, [id]: PLAN_MOVED }));
      } else {
        setErrors((p) => ({ ...p, [id]: message(e) }));
      }
    },
    [reload],
  );

  const apply = useCallback(
    async (id: string) => {
      setFlag(setRunning, id, true);
      try {
        await applyPlan(id, csrf);
      } catch (e) {
        setRefusals((p) => ({ ...p, [id]: gateRefusalText(e) }));
      } finally {
        setFlag(setRunning, id, false);
        await reload(id);
        onChanged();
      }
    },
    [csrf, reload, onChanged],
  );

  const decide = useCallback(
    async (id: string, decision: "approve" | "reject", version: number, thenRun: boolean) => {
      setFlag(setBusy, id, true);
      setErrors((p) => ({ ...p, [id]: null }));
      setRefusals((p) => ({ ...p, [id]: null }));
      try {
        await decidePlan(id, decision, version, csrf);
      } catch (e) {
        await fail(id, e);
        setFlag(setBusy, id, false);
        return;
      }
      try {
        if (thenRun) await apply(id);
        else {
          await reload(id);
          onChanged();
        }
      } finally {
        setFlag(setBusy, id, false);
      }
    },
    [csrf, fail, apply, reload, onChanged],
  );

  const run = useCallback(
    async (id: string) => {
      setFlag(setBusy, id, true);
      setRefusals((p) => ({ ...p, [id]: null }));
      try {
        await apply(id);
      } finally {
        setFlag(setBusy, id, false);
      }
    },
    [apply],
  );

  return (
    <section data-slot="run-waiting" aria-label="The plan that waits for you" className="space-y-3">
      <h2 className="m-0 flex items-center gap-1.5 text-base font-semibold">
        <Hand aria-hidden="true" className="size-4" />
        It proposes this plan
      </h2>
      {planIds.map((id) => {
        const d = plans[id];
        if (!d) {
          return (
            <p key={id} className="m-0 text-sm">
              <Link
                to={planPath(id)}
                className="font-medium text-fg-accent underline-offset-2 hover:underline"
              >
                Review the plan
              </Link>{" "}
              <span className="mono text-xs text-fg-muted">{id}</span>
            </p>
          );
        }
        return (
          <PlanBlock
            key={id}
            plan={fullFromDetail(d.brief?.title ?? `Plan ${d.id}`, planPath(d.id), d)}
            current={planNow(d)}
            nowMs={nowMs}
            busy={busy[id] === true}
            error={errors[id] ?? null}
            onApprove={(v) => void decide(id, "approve", v, false)}
            onApproveAndRun={(v) => void decide(id, "approve", v, true)}
            onRun={() => void run(id)}
            runRefusal={refusals[id] ?? null}
            onReject={() => void decide(id, "reject", d.version, false)}
          />
        );
      })}
      <p className="m-0 flex flex-wrap items-center gap-x-2 text-sm text-fg-muted">
        When the plan has run, the agent goes on.
        {cancel ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={cancel.busy}
            onClick={cancel.onCancel}
          >
            Cancel run
          </Button>
        ) : null}
      </p>
    </section>
  );
}
