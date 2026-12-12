import { DependencyMap } from "~/components/dependency-map";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getDependencyMap, isSignedOut, loadSignedIn } from "~/lib/api";
import { dependencyMapView } from "~/lib/views";
import type { Route } from "./+types/estate.map";

export const handle = { view: dependencyMapView, assist: "estate.map" as const };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Dependency map - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(() => getDependencyMap());
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Dependency map</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function DependencyMapPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return (
    <section className="space-y-4">
      <TreeButton />
      <h1 className="text-2xl font-semibold">Dependency map</h1>
      <p className="text-sm text-muted-foreground">
        What runs on what, and what leans on what. Select an entity to see what goes with it when it
        goes away.
      </p>
      <DependencyMap graph={loaderData} />
    </section>
  );
}
