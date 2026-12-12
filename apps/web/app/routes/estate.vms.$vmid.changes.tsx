import { EntityChanges } from "~/components/entity-changes";
import { loadSignedIn } from "~/lib/api";
import { loadTimeline } from "~/lib/timeline-load";
import { vmTabView } from "~/lib/views";
import type { Route } from "./+types/estate.vms.$vmid.changes";

export const handle = { view: vmTabView("changes"), assist: "estate.changes" as const };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `VM ${params.vmid} changes - infra-plane` }];
}

// The entity is fixed to this VM; the window, kind and actor filters ride the address.
export async function clientLoader({ request, params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadTimeline(new URL(request.url).search, `vm:${params.vmid}`));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function VmChangesTab({ loaderData, params }: Route.ComponentProps) {
  return <EntityChanges loaderData={loaderData} entity={`vm:${params.vmid}`} />;
}
