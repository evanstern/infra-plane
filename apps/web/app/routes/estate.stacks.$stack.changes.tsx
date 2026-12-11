import { EntityChanges } from "~/components/entity-changes";
import { loadSignedIn } from "~/lib/api";
import { loadTimeline } from "~/lib/timeline-load";
import { stackTabView } from "~/lib/views";
import type { Route } from "./+types/estate.stacks.$stack.changes";

export const handle = { view: stackTabView("changes") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Stack ${params.stack} changes - infra-plane` }];
}

// The entity is fixed to this stack (`stack:<host>/<stack>`); the window, kind and actor filters
// ride the address.
export async function clientLoader({ request, params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadTimeline(new URL(request.url).search, `stack:${params.stack}`));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function StackChangesTab({ loaderData, params }: Route.ComponentProps) {
  return <EntityChanges loaderData={loaderData} entity={`stack:${params.stack}`} />;
}
