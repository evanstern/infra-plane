import { useState } from "react";
import { useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { checkVmTask, vmContextId } from "~/lib/agents";
import { runPath, startRun } from "~/lib/api";

/**
 * "Check this VM" (spec 052): starts an agent run about the VM and opens its page. The agent reads;
 * a change it wants comes back as a plan the operator approves. Used by the VM head's Actions menu.
 */
export function useCheckVm(vm: { vmid: number; name: string }) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    setBusy(true);
    setError(null);
    try {
      const run = await startRun(
        {
          task: checkVmTask(vm),
          contextIds: [vmContextId(vm.vmid)],
          idempotencyKey: crypto.randomUUID(),
        },
        csrf,
      );
      await navigate(runPath(run.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  return { busy, error, check };
}
