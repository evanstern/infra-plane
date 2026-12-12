import { NetworkTabPage } from "~/components/network/network-tab";
import { loadSignedIn } from "~/lib/api";
import { loadRecordsTab } from "~/lib/network";
import { serviceTabView } from "~/lib/views";
import type { Route } from "./+types/estate.services.$service.dns-records";

export const handle = { view: serviceTabView("dns-records") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Service ${params.service} DNS records - infra-plane` }];
}

// The DNS instances mapped to this service and their rows, read on demand (spec 074).
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadRecordsTab(params.service));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function ServiceDnsRecordsTab({ loaderData }: Route.ComponentProps) {
  return <NetworkTabPage kind="records" loaderData={loaderData} />;
}
