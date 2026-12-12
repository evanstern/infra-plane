import { useOutletContext } from "react-router";
import { SignInCard } from "~/components/sign-in-card";
import { VmResources } from "~/components/vm-resources";
import { isSignedOut, loadSignedIn } from "~/lib/api";
import { vmTabView } from "~/lib/views";
import type { VmLayoutData } from "~/lib/vm-layout";
import { loadVmResources } from "~/lib/vm-resources";
import type { Route } from "./+types/estate.vms.$vmid.resources";

export const handle = { view: vmTabView("resources") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `VM ${params.vmid} resources - infra-plane` }];
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadVmResources(params.vmid));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function VmResourcesTab({ loaderData }: Route.ComponentProps) {
  const { vm, stale } = useOutletContext<VmLayoutData>();
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <VmResources vm={vm} stale={stale} data={loaderData} />;
}
