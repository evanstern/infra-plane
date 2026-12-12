import { StackDriftSection } from "~/components/drift/stack-drift-section";
import { EntityChanges } from "~/components/entity-changes";
import { isSignedOut, loadSignedIn } from "~/lib/api";
import { loadStackChanges, type StackChangesLoad } from "~/lib/stack-changes";
import { stackTabView } from "~/lib/views";
import type { Route } from "./+types/estate.stacks.$stack.changes";

export const handle = { view: stackTabView("changes"), assist: "estate.changes" as const };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Stack ${params.stack} changes - infra-plane` }];
}

// The entity is fixed to this stack (`stack:<host>/<stack>`); the window, kind and actor filters
// ride the address. The stack's declared-vs-running view (spec 056) comes with it.
export async function clientLoader({ request, params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadStackChanges(new URL(request.url).search, params.stack));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function StackChangesTab({ loaderData, params }: Route.ComponentProps) {
  const drift = isSignedOut(loaderData) ? null : (loaderData as StackChangesLoad).drift;
  return (
    <div className="space-y-8">
      {drift ? <StackDriftSection drift={drift} /> : null}
      <EntityChanges loaderData={loaderData} entity={`stack:${params.stack}`} />
    </div>
  );
}
