import { EntityHealthTab } from "~/components/health/entity-health";
import { getEntityHealth, loadSignedIn } from "~/lib/api";
import { stackTabView } from "~/lib/views";
import type { Route } from "./+types/estate.stacks.$stack.health";

export const handle = { view: stackTabView("health") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Stack ${params.stack} health - infra-plane` }];
}

// The entity is fixed to this stack; the report's own filters do not apply on a tab.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => getEntityHealth(`stack:${params.stack}`));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function StackHealthTab({ loaderData, params }: Route.ComponentProps) {
  return <EntityHealthTab loaderData={loaderData} expiryEntity={`stack:${params.stack}`} />;
}
