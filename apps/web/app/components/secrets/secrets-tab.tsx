// The Secrets tab of a stack or a service (spec 057): its sources line and its rows. The tab is
// shown only when the entity has a row, so the table is never empty here.
import type { SecretInventory } from "@infra-plane/contracts";
import { SignInCard } from "~/components/sign-in-card";
import { isSignedOut, type SignedOut } from "~/lib/api";
import { useNowMs } from "~/lib/use-now";
import { SecretsTable, SourcesLine } from "./secrets-sections";

export function SecretsTab({ inventory }: { inventory: SecretInventory }) {
  const nowMs = useNowMs() || Date.now();
  return (
    <section className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Names, sources and ages only. A secret's value is never read or shown here.
      </p>
      <SourcesLine sources={inventory.sources} nowMs={nowMs} />
      {inventory.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No secret is referenced here.</p>
      ) : (
        <SecretsTable rows={inventory.rows} label="Secrets" showStacks={false} />
      )}
    </section>
  );
}

export function SecretsTabPage({ loaderData }: { loaderData: SecretInventory | SignedOut }) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <SecretsTab inventory={loaderData} />;
}
