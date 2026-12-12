import { SecretsTabPage } from "~/components/secrets/secrets-tab";
import { loadSignedIn } from "~/lib/api";
import { loadSecretsTab } from "~/lib/secrets";
import { serviceTabView } from "~/lib/views";
import type { Route } from "./+types/estate.services.$service.secrets";

export const handle = { view: serviceTabView("secrets") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Service ${params.service} secrets - infra-plane` }];
}

// The entity is fixed to this service; its rows are read on demand (spec 057).
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadSecretsTab(params.service));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function ServiceSecretsTab({ loaderData }: Route.ComponentProps) {
  return <SecretsTabPage loaderData={loaderData} />;
}
