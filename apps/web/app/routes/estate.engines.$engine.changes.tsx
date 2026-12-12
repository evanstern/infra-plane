import { EntityChanges } from "~/components/entity-changes";
import { loadSignedIn } from "~/lib/api";
import { loadTimeline } from "~/lib/timeline-load";
import type { Route } from "./+types/estate.engines.$engine.changes";

export const handle = { assist: "estate.changes" as const };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Context engine ${params.engine} changes - infra-plane` }];
}

// The entity is fixed to this engine; the window, kind and actor filters ride the address.
export async function clientLoader({ request, params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadTimeline(new URL(request.url).search, `engine:${params.engine}`));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function EngineChangesTab({ loaderData, params }: Route.ComponentProps) {
  return <EntityChanges loaderData={loaderData} entity={`engine:${params.engine}`} />;
}
