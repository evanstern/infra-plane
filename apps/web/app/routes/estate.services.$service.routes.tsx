import { NetworkTabPage } from "~/components/network/network-tab";
import { loadSignedIn } from "~/lib/api";
import { loadRoutesTab } from "~/lib/network";
import { serviceTabView } from "~/lib/views";
import type { Route } from "./+types/estate.services.$service.routes";

export const handle = { view: serviceTabView("routes") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Service ${params.service} routes - infra-plane` }];
}

// The proxy instances mapped to this service and their rows, read on demand (spec 074).
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadRoutesTab(params.service));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function ServiceRoutesTab({ loaderData }: Route.ComponentProps) {
  return <NetworkTabPage kind="routes" loaderData={loaderData} />;
}
