import { EngineHealthView } from "~/components/engines/engine-health";
import { SignInCard } from "~/components/sign-in-card";
import { getEngineHealth, isSignedOut, loadSignedIn } from "~/lib/api";
import { engineView } from "~/lib/views";
import type { Route } from "./+types/estate.engines.$engine.health";

export const handle = { view: engineView, assist: "estate.engine" as const };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Context engine ${params.engine} health - infra-plane` }];
}

// Built from infra-plane's own call records: loading it never calls the engine.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => getEngineHealth(params.engine));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function EngineHealthTab({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  if (!loaderData) return <p className="text-sm">No context engine of this name.</p>;
  return <EngineHealthView data={loaderData} />;
}
