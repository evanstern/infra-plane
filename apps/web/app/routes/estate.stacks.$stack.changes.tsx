import { DeployHistory } from "~/components/deploy/deploy-history";
import { StackConfigSection } from "~/components/drift/stack-config-section";
import { StackDriftSection } from "~/components/drift/stack-drift-section";
import { EntityChanges } from "~/components/entity-changes";
import { isSignedOut, loadSignedIn } from "~/lib/api";
import { parseStackKey } from "~/lib/runtime";
import { loadStackChanges, type StackChangesLoad } from "~/lib/stack-changes";
import { stackTabView } from "~/lib/views";
import type { Route } from "./+types/estate.stacks.$stack.changes";

export const handle = { view: stackTabView("changes"), assist: "estate.changes" as const };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Stack ${params.stack} changes - infra-plane` }];
}

// The entity is fixed to this stack (`stack:<host>/<stack>`); the window, kind and actor filters
// ride the address. The stack's declared-vs-running view (spec 056) and its deploy history with
// rollback (spec 058) come with it.
export async function clientLoader({ request, params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadStackChanges(new URL(request.url).search, params.stack));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function StackChangesTab({ loaderData, params }: Route.ComponentProps) {
  const loaded = isSignedOut(loaderData) ? null : (loaderData as StackChangesLoad);
  const drift = loaded?.drift ?? null;
  const deploys = loaded?.deploys ?? null;
  const config = loaded?.config ?? null;
  const parsed = parseStackKey(params.stack);
  return (
    <div className="space-y-8">
      {drift ? <StackDriftSection drift={drift} /> : null}
      {config ? <StackConfigSection check={config} /> : null}
      {deploys && parsed ? (
        <DeployHistory host={parsed.host} stack={parsed.stack} deploys={deploys} />
      ) : null}
      <EntityChanges loaderData={loaderData} entity={`stack:${params.stack}`} />
    </div>
  );
}
