import { EntityChanges } from "~/components/entity-changes";
import { loadSignedIn } from "~/lib/api";
import { loadTimeline } from "~/lib/timeline-load";
import type { Route } from "./+types/estate.nodes.$node.changes";

// The node view comes from the node layout; this tab adds its assist profile (spec 070 D7).
export const handle = { assist: "estate.changes" as const };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Node ${params.node} changes - infra-plane` }];
}

// The entity is fixed to this node; the window, kind and actor filters ride the address.
export async function clientLoader({ request, params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadTimeline(new URL(request.url).search, `node:${params.node}`));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function NodeChangesTab({ loaderData, params }: Route.ComponentProps) {
  return <EntityChanges loaderData={loaderData} entity={`node:${params.node}`} />;
}
