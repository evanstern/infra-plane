import { Button } from "@infra-plane/ui/components/ui/button";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { PlanMark } from "~/components/workload-actions";
import { ApiError, createStackPlan, planPath } from "~/lib/api";
import { DEPLOY_LABEL, type DeploysResponse, isUpToDate } from "~/lib/deploys";

/**
 * Deploy on a stack's header (spec 058, US1). It shows only where a runner serves the stack. A click
 * plans the deploy of the declared revision and opens the plan: nothing runs until an operator
 * approves and applies it. When the declared revision already runs, it says "Up to date" and makes
 * no plan.
 */
export function StackDeployAction({
  host,
  stack,
  deploys,
}: {
  host: string;
  stack: string;
  deploys: DeploysResponse | null;
}) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upToDate, setUpToDate] = useState(false);

  if (deploys === null || deploys.runner === null) return null;
  if (upToDate || isUpToDate(deploys)) {
    return (
      <span data-slot="deploy-up-to-date" role="status" className="text-sm text-fg-muted">
        Deploy: up to date
      </span>
    );
  }

  async function plan() {
    setBusy(true);
    setError(null);
    try {
      const created = await createStackPlan("stack.deploy", host, stack, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      if (e instanceof ApiError && e.code === "deploy.up_to_date") {
        setUpToDate(true);
      } else {
        setError(e instanceof Error ? e.message : "Unexpected error");
      }
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        aria-label={`${DEPLOY_LABEL} ${stack}`}
        onClick={() => void plan()}
      >
        {DEPLOY_LABEL}
        <PlanMark />
      </Button>
      {error ? (
        <span role="alert" className="w-full text-right text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </div>
  );
}
