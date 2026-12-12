import { EntityHealthTab } from "~/components/health/entity-health";
import { getEntityHealth, loadSignedIn } from "~/lib/api";
import type { Route } from "./+types/estate.nodes.$node.health";

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Node ${params.node} health - infra-plane` }];
}

// The entity is fixed to this node; the report's own filters do not apply on a tab.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => getEntityHealth(`node:${params.node}`));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function NodeHealthTab({ loaderData, params }: Route.ComponentProps) {
  return (
    <EntityHealthTab
      loaderData={loaderData}
      hygieneEntity={`node:${params.node}`}
      expiryEntity={`node:${params.node}`}
    />
  );
}
