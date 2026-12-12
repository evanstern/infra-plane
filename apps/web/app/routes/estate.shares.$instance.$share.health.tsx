import { EntityHealthTab } from "~/components/health/entity-health";
import { getEntityHealth, loadSignedIn } from "~/lib/api";
import { shareTabView } from "~/lib/views";
import type { Route } from "./+types/estate.shares.$instance.$share.health";

export const handle = { view: shareTabView("health") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Share ${params.instance}/${params.share} health - infra-plane` }];
}

// The entity is fixed to this share; the report's own filters do not apply on a tab.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => getEntityHealth(`share:${params.instance}/${params.share}`));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function ShareHealthTab({ loaderData, params }: Route.ComponentProps) {
  return (
    <EntityHealthTab
      loaderData={loaderData}
      expiryEntity={`share:${params.instance}/${params.share}`}
    />
  );
}
