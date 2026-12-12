import { useOutletContext } from "react-router";
import { EntityChanges } from "~/components/entity-changes";
import { getService, isSignedOut, loadSignedIn } from "~/lib/api";
import type { ServiceLayoutData } from "~/lib/service-layout";
import { changesEntityKey } from "~/lib/services";
import { loadTimeline } from "~/lib/timeline-load";
import { serviceTabView } from "~/lib/views";
import type { Route } from "./+types/estate.services.$service.changes";

export const handle = { view: serviceTabView("changes"), assist: "estate.changes" as const };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Service ${params.service} changes - infra-plane` }];
}

// The timeline filter takes one entity, so the tab passes the service's stack when it has one
// (where the changes are made) and the service itself otherwise (deviation D28); the window, kind
// and actor filters ride the address.
export async function clientLoader({ request, params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    const entry = await getService(params.service);
    const entity = entry ? changesEntityKey(entry) : `service:${params.service}`;
    return loadTimeline(new URL(request.url).search, entity);
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function ServiceChangesTab({ loaderData, params }: Route.ComponentProps) {
  const ctx = useOutletContext<ServiceLayoutData | undefined>();
  const entity = ctx?.entry ? changesEntityKey(ctx.entry) : `service:${params.service}`;
  if (isSignedOut(loaderData)) return <EntityChanges loaderData={loaderData} entity={entity} />;
  return <EntityChanges loaderData={loaderData} entity={entity} />;
}
