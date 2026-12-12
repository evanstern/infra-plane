import { SecretsTabPage } from "~/components/secrets/secrets-tab";
import { loadSignedIn } from "~/lib/api";
import { loadSecretsTab } from "~/lib/secrets";
import { stackTabView } from "~/lib/views";
import type { Route } from "./+types/estate.stacks.$stack.secrets";

export const handle = { view: stackTabView("secrets") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Stack ${params.stack} secrets - infra-plane` }];
}

// The entity is fixed to this stack; its rows are read on demand (spec 057).
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(() => loadSecretsTab(params.stack));
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return <p className="text-sm text-muted-foreground">Loading...</p>;
}

export default function StackSecretsTab({ loaderData }: Route.ComponentProps) {
  return <SecretsTabPage loaderData={loaderData} />;
}
