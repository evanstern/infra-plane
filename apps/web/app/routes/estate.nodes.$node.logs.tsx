import { StoreLogs } from "~/components/logs/store-logs";
import { getLogStore, loadSignedIn } from "~/lib/api";
import type { Route } from "./+types/estate.nodes.$node.logs";

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Node ${params.node} logs - infra-plane` }];
}

// The Logs tab reads the log store for this entity (spec 061); the tab is listed only with a store.
export async function clientLoader() {
  return loadSignedIn(() => getLogStore());
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function NodeLogsTab({ loaderData, params }: Route.ComponentProps) {
  if (!loaderData || "signedOut" in loaderData) {
    return <p className="text-sm text-muted-foreground">No log store is configured.</p>;
  }
  return <StoreLogs entity={`node:${params.node}`} storeName={loaderData.name} />;
}
