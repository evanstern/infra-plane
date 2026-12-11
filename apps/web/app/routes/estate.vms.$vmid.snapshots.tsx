import { useOutletContext } from "react-router";
import { SignInCard } from "~/components/sign-in-card";
import { VmSnapshots } from "~/components/vm-snapshots";
import { getSnapshots, isSignedOut, loadSignedIn, type SnapshotList } from "~/lib/api";
import { vmTabView } from "~/lib/views";
import type { VmLayoutData } from "~/lib/vm-layout";
import type { Route } from "./+types/estate.vms.$vmid.snapshots";

export const handle = { view: vmTabView("snapshots") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `VM ${params.vmid} snapshots - infra-plane` }];
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    let snapshots: SnapshotList | null = null;
    let snapshotError: string | null = null;
    try {
      snapshots = await getSnapshots(params.vmid);
    } catch (e) {
      snapshotError = e instanceof Error ? e.message : "Unexpected error";
    }
    return { snapshots, snapshotError };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function VmSnapshotsTab({ loaderData }: Route.ComponentProps) {
  const { vm, stale } = useOutletContext<VmLayoutData>();
  if (isSignedOut(loaderData)) return <SignInCard />;
  return (
    <VmSnapshots
      vm={vm}
      stale={stale}
      snapshots={loaderData.snapshots}
      snapshotError={loaderData.snapshotError}
    />
  );
}
