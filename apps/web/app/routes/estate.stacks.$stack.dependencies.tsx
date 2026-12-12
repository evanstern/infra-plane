import { DependenciesTabPage } from "~/components/dependencies-tab";
import { loadSignedIn } from "~/lib/api";
import { loadDependenciesTab } from "~/lib/dependencies";
import { stackTabView } from "~/lib/views";
import type { Route } from "./+types/estate.stacks.$stack.dependencies";

export const handle = { view: stackTabView("dependencies") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Stack ${params.stack} dependencies - infra-plane` }];
}

// The entity is fixed to this stack; the graph is read on demand (spec 055).
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadDependenciesTab(`stack:${params.stack}`));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function StackDependenciesTab({ loaderData }: Route.ComponentProps) {
  return <DependenciesTabPage loaderData={loaderData} />;
}
