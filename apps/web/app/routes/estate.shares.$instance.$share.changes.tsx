import { EntityChanges } from "~/components/entity-changes";
import { loadSignedIn } from "~/lib/api";
import { loadTimeline } from "~/lib/timeline-load";
import { shareTabView } from "~/lib/views";
import type { Route } from "./+types/estate.shares.$instance.$share.changes";

export const handle = { view: shareTabView("changes") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Share ${params.instance}/${params.share} changes - infra-plane` }];
}

// The entity is fixed to this share; the window, kind and actor filters ride the address.
export async function clientLoader({ request, params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() =>
    loadTimeline(new URL(request.url).search, `share:${params.instance}/${params.share}`),
  );
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function ShareChangesTab({ loaderData, params }: Route.ComponentProps) {
  return (
    <EntityChanges loaderData={loaderData} entity={`share:${params.instance}/${params.share}`} />
  );
}
