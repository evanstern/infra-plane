// "Remount" for one declared client mount (spec 060, FR-005): a plan, never a write on click. The
// button shows only for a mount that does not answer and only when a mount probe can remount.
import type { ClientMountView } from "@infra-plane/contracts";
import { Button } from "@infra-plane/ui/components/ui/button";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { PlanMark } from "~/components/workload-actions";
import { createRemountPlan, planPath } from "~/lib/api";
import { canRemount } from "~/lib/storage";

export function MountActions({
  mount,
  share,
  remountAvailable,
}: {
  mount: Pick<ClientMountView, "host" | "mountPoint" | "state">;
  /** `<instance>/<share>`. */
  share: string;
  /** Some mount probe has the remount capability. */
  remountAvailable: boolean;
}) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!remountAvailable || !canRemount(mount)) return null;

  async function plan() {
    setBusy(true);
    setError(null);
    try {
      const created = await createRemountPlan(
        { host: mount.host, mountPoint: mount.mountPoint, share },
        csrf,
      );
      await navigate(planPath(created.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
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
        aria-label={`Remount ${mount.mountPoint} on ${mount.host}`}
        onClick={() => void plan()}
      >
        Remount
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
