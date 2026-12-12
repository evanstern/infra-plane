import { NodeResources } from "~/components/node-resources";
import { SignInCard } from "~/components/sign-in-card";
import { isSignedOut, loadSignedIn } from "~/lib/api";
import { loadNodeResources } from "~/lib/node-resources";
import type { Route } from "./+types/estate.nodes.$node.resources";

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Node ${params.node} resources - infra-plane` }];
}

// Allocation and history of the node (spec 106); the tab is listed only when the adapter reports it.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadNodeResources(params.node));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function NodeResourcesTab({ loaderData, params }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <NodeResources node={params.node} data={loaderData} />;
}
