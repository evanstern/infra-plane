import { EngineRetrievalView } from "~/components/engines/engine-retrieval";
import { SignInCard } from "~/components/sign-in-card";
import { getEngineRetrieval, isSignedOut, loadSignedIn } from "~/lib/api";
import { engineView } from "~/lib/views";
import type { Route } from "./+types/estate.engines.$engine.retrieval";

export const handle = { view: engineView, assist: "estate.engine" as const };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Context engine ${params.engine} retrieval - infra-plane` }];
}

// Counted from infra-plane's own records: loading it never calls the engine.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => getEngineRetrieval(params.engine));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function EngineRetrievalTab({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  if (!loaderData) return <p className="text-sm">No context engine of this name.</p>;
  return <EngineRetrievalView data={loaderData} />;
}
