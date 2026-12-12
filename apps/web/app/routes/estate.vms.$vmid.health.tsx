import { EntityHealthTab } from "~/components/health/entity-health";
import { getEntityHealth, loadSignedIn } from "~/lib/api";
import { vmTabView } from "~/lib/views";
import type { Route } from "./+types/estate.vms.$vmid.health";

export const handle = { view: vmTabView("health") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `VM ${params.vmid} health - infra-plane` }];
}

// The entity is fixed to this VM; the report's own filters do not apply on a tab.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => getEntityHealth(`vm:${params.vmid}`));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function VmHealthTab({ loaderData, params }: Route.ComponentProps) {
  return (
    <EntityHealthTab
      loaderData={loaderData}
      hygieneEntity={`vm:${params.vmid}`}
      expiryEntity={`vm:${params.vmid}`}
    />
  );
}
