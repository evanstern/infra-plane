import { EffectMark } from "@infra-plane/ui/components/ds/effect-mark";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { checkVmTask, vmContextId } from "~/lib/agents";
import { runPath, startRun } from "~/lib/api";

/**
 * "Check this VM" (spec 052): starts an agent run about the VM and opens its page. The agent reads;
 * a change it wants comes back as a plan the operator approves. Without a configured runtime the
 * button is disabled and says why, with a link to where one is added.
 */
export function CheckVmCard({
  vm,
  hasRuntime,
}: {
  vm: { vmid: number; name: string };
  hasRuntime: boolean;
}) {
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

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Agent</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="max-w-prose text-fg-muted">
          An agent reads this VM's state, snapshots, backups and recent timeline and reports. If a
          change is needed it proposes a plan; you approve it on the plan page.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-run="check"
            disabled={busy || !hasRuntime}
            aria-describedby={hasRuntime ? undefined : "check-vm-reason"}
            onClick={() => void check()}
          >
            Check this VM
          </Button>
          <EffectMark effect="run" />
        </div>
        {hasRuntime ? null : (
          <p id="check-vm-reason" data-slot="check-vm-reason" className="text-fg-muted">
            No agent runtime is configured.{" "}
            <Link to="/settings" className="text-fg-accent underline-offset-2 hover:underline">
              Add one in Settings
            </Link>
            .
          </p>
        )}
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
