import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { EngineList } from "~/components/engines/engine-list";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getEngines, isSignedOut, loadSignedIn } from "~/lib/api";
import { listLede } from "~/lib/engines";
import { enginesView } from "~/lib/views";
import type { Route } from "./+types/estate.engines";

export const handle = { view: enginesView, assist: "estate.engines" as const };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Context engines - infra-plane" }];
}

export async function clientLoader() {
  return loadSignedIn(() => getEngines());
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Context engines</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function EnginesPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  const { engines, adapters } = loaderData;
  return (
    <section className="space-y-6">
      <div className="flex items-center gap-2">
        <TreeButton />
        <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
          Estate / Context engines
        </nav>
      </div>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Context engines</h1>
        {engines.length > 0 ? (
          <p className="text-sm text-muted-foreground">{listLede(engines.length, adapters)}</p>
        ) : null}
      </div>
      {engines.length === 0 ? (
        <Card data-slot="engines-empty">
          <CardHeader>
            <CardTitle>
              <h2>No context engine is configured</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              A context engine is a system infra-plane searches for every question. Add Akashic with
              IP_AKASHIC_URL and IP_AKASHIC_TOKEN, or any server that speaks the MCP search and
              fetch convention with a file named by IP_MCP_SOURCES_FILE.
            </p>
            <p className="text-muted-foreground">
              The steps and the file's keys are in docs/mcp-sources.md.
            </p>
          </CardContent>
        </Card>
      ) : (
        <EngineList engines={engines} />
      )}
    </section>
  );
}
