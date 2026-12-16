import { formatTime } from "@infra-plane/ui/lib/format";
import { useOutletContext } from "react-router";
import { DeployHint } from "~/components/deploy/deploy-hint";
import { ReconcileSwitch } from "~/components/drift/reconcile-switch";
import { StackUpdatesSection } from "~/components/image-updates/stack-updates-section";
import { StackContainers } from "~/components/stack-containers";
import { StackStorageLine } from "~/components/stack-storage-line";
import type { StackLayoutData } from "~/lib/stack-layout";

// The stack's Overview tab (spec 161): its containers as one-line rows that open in place, then
// storage and networks in one line and Reconcile in one line.
export function meta() {
  return [{ title: "Stack overview - infra-plane" }];
}

export default function StackOverview() {
  const {
    host,
    detail,
    deploys,
    reconcile = null,
    updates = null,
  } = useOutletContext<StackLayoutData>();
  return (
    <div className="space-y-6">
      {detail.reachable ? null : (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          Host {host.name} is unreachable. Showing the last read
          {detail.readAt ? `, ${formatTime(detail.readAt)}` : ": none yet"}
          {detail.error ? ` (${detail.error})` : ""}. Changes are disabled until it responds.
        </p>
      )}

      {deploys && deploys.runner === null ? <DeployHint /> : null}

      {updates ? <StackUpdatesSection updates={updates} /> : null}

      <section aria-labelledby="containers-heading" className="space-y-2">
        <h2 id="containers-heading" className="text-base font-semibold">
          Containers
        </h2>
        <StackContainers host={host} detail={detail} />
      </section>

      <StackStorageLine detail={detail} />

      <ReconcileSwitch
        key={`${host.name}/${detail.name}`}
        host={host.name}
        stack={detail.name}
        initial={reconcile}
      />
    </div>
  );
}
