import type { RuntimeHostState, WorkloadView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { ClipboardList } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { createWorkloadPlan, planPath } from "~/lib/api";

type WorkloadAction = "workload.restart" | "workload.stop";

/** The "makes a plan" mark (additions 4.9): neutral, told apart by its words and icon. */
export function PlanMark() {
  return (
    <span className="inline-flex items-center gap-1 rounded-sm bg-bg-chip px-1.5 py-0.5 text-micro font-normal text-fg-muted">
      <ClipboardList aria-hidden className="size-3" />
      makes a plan
    </span>
  );
}

type WorkloadRef = Pick<WorkloadView, "host" | "id" | "name" | "state">;
type HostRef = Pick<RuntimeHostState, "capabilities" | "reachable">;

/**
 * The actions a workload offers now: Restart where the host can, Stop where it can and the
 * workload is up. None while the host does not answer. Shared by the buttons here and by the
 * stack head's Actions menu.
 */
export function workloadActionList(
  host: HostRef,
  workload: Pick<WorkloadView, "state">,
): { action: WorkloadAction; label: string }[] {
  if (!host.reachable) return [];
  const up = workload.state !== "stopped" && workload.state !== "exited";
  return [
    ...(host.capabilities.restart
      ? [{ action: "workload.restart" as const, label: "Restart" }]
      : []),
    ...(host.capabilities.stop && up ? [{ action: "workload.stop" as const, label: "Stop" }] : []),
  ];
}

/** Plans a workload change and opens the plan; nothing runs until the plan is approved. */
export function useWorkloadPlanner(workload: WorkloadRef | undefined) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function plan(action: WorkloadAction) {
    if (!workload) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createWorkloadPlan(action, workload.host, workload.id, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  return { busy, error, plan };
}

/**
 * Restart and Stop for one workload. Each click plans the change and opens the plan; nothing runs
 * until the plan is approved. A button shows only when the host has the capability (Stop also only
 * for a workload that is up) and the host answered its last read.
 */
export function WorkloadActions({ host, workload }: { host: HostRef; workload: WorkloadRef }) {
  const { busy, error, plan } = useWorkloadPlanner(workload);
  const actions = workloadActionList(host, workload);
  if (actions.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {actions.map((a) => (
        <Button
          key={a.action}
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          aria-label={`${a.label} ${workload.name}`}
          onClick={() => void plan(a.action)}
        >
          {a.label}
          <PlanMark />
        </Button>
      ))}
      {error ? (
        <span role="alert" className="w-full text-right text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </div>
  );
}
