import { DependenciesTabPage } from "~/components/dependencies-tab";
import { loadSignedIn } from "~/lib/api";
import { loadDependenciesTab } from "~/lib/dependencies";
import { serviceTabView } from "~/lib/views";
import type { Route } from "./+types/estate.services.$service.dependencies";

export const handle = { view: serviceTabView("dependencies") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Service ${params.service} dependencies - infra-plane` }];
}

// The entity is fixed to this service; the graph is read on demand (spec 055).
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadDependenciesTab(`service:${params.service}`));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function ServiceDependenciesTab({ loaderData }: Route.ComponentProps) {
  return <DependenciesTabPage loaderData={loaderData} />;
}
