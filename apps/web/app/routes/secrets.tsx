import { SecretsTable, SourcesLine } from "~/components/secrets/secrets-sections";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getSecrets, isSignedOut, loadSignedIn, type SecretInventory } from "~/lib/api";
import { useNowMs } from "~/lib/use-now";
import { secretsView } from "~/lib/views";
import type { Route } from "./+types/secrets";

export const handle = { view: secretsView, assist: "secrets" as const };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Secrets - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(() => getSecrets());
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Secrets</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function SecretsPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <SecretsView inventory={loaderData} />;
}

function SecretsView({ inventory }: { inventory: SecretInventory }) {
  const nowMs = useNowMs() || Date.now();
  return (
    <section className="space-y-6">
      <TreeButton />
      <h1 className="text-2xl font-semibold">Secrets</h1>
      <p className="text-sm text-muted-foreground">
        Names, sources and ages only. A secret's value is never read or shown here.
      </p>
      <SourcesLine sources={inventory.sources} nowMs={nowMs} />
      {inventory.sources.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No secret source is configured. Add one to list the secrets your stacks use and when each
          was last rotated (see docs/secrets.md).
        </p>
      ) : inventory.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No source reports a secret.</p>
      ) : (
        <SecretsTable rows={inventory.rows} label="Secrets" />
      )}
    </section>
  );
}
