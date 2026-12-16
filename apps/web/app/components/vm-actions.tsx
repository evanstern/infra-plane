import { Button } from "@infra-plane/ui/components/ui/button";
import { useState } from "react";
import { Link, useNavigate, useRouteLoaderData } from "react-router";
import { createBackupPlan, createPlan, type PlanAction, planPath } from "~/lib/api";
import { availableVmPowerActions } from "~/lib/commands";
import type { loader as rootLoader } from "../root";

export function useCsrf(): string | null {
  const root = useRouteLoaderData<typeof rootLoader>("root");
  return root?.csrf ?? null;
}

interface Props {
  vm: { vmid: number; name: string; status: string; lock: string | null };
  stale: boolean;
  showDetails?: boolean;
  /** The hypervisor reports `backups.create`: show "Back up now" (FR-026). */
  canBackUp?: boolean;
}

/**
 * Plans a VM's changes: each call creates the plan and opens it; nothing runs until the plan is
 * approved. Shared by the inventory rows' buttons and the VM head's Actions menu.
 */
export function useVmPlanner(vm: { vmid: number }) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function plan(action: PlanAction) {
    setBusy(true);
    setError(null);
    try {
      const created = await createPlan(action, vm.vmid, {}, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  async function backUp() {
    setBusy(true);
    setError(null);
    try {
      const created = await createBackupPlan(vm.vmid, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  return { busy, error, plan, backUp };
}

/** Power actions for one VM. Each click plans the change; nothing runs until the plan is approved. */
export function VmActions({ vm, stale, showDetails = true, canBackUp = false }: Props) {
  const { busy, error, plan, backUp } = useVmPlanner(vm);
  const available = availableVmPowerActions(vm, stale);

  const showBackUp = canBackUp && !stale && !vm.lock;

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {available.map((a) => (
        <Button
          key={a.action}
          data-run={a.id}
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          aria-label={`${a.label} ${vm.name}`}
          onClick={() => void plan(a.action)}
        >
          {a.label}
        </Button>
      ))}
      {showBackUp ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          data-run="backup"
          aria-label={`Back up ${vm.name} now`}
          onClick={() => void backUp()}
        >
          Back up now
        </Button>
      ) : null}
      {showDetails ? (
        <Button asChild size="sm" variant="ghost">
          <Link to={`/estate/vms/${vm.vmid}`} aria-label={`Details for ${vm.name}`}>
            Details
          </Link>
        </Button>
      ) : null}
      {error ? (
        <span role="alert" className="w-full text-right text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </div>
  );
}
