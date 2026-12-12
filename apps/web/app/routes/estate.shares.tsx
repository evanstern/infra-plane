import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Link, useRevalidator } from "react-router";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import {
  InstanceSummary,
  RescanButton,
  ShareEntriesTable,
  SharesBreadcrumb,
} from "~/components/storage/share-parts";
import { getInstanceShares, getStorageInstances, isSignedOut, loadSignedIn } from "~/lib/api";
import { instanceAddress, SHARES_ADDRESS } from "~/lib/storage";
import { useNowMs } from "~/lib/use-now";
import { sharesView } from "~/lib/views";
import type { Route } from "./+types/estate.shares";

export const handle = { view: sharesView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Shares - infra-plane" }];
}

// Shares > instance > share (spec 082 D5): every NAS instance, then its shared folders.
export async function clientLoader() {
  return loadSignedIn(async () => {
    const instances = await getStorageInstances();
    const groups = await Promise.all(instances.map((i) => getInstanceShares(i.name)));
    return { groups: groups.flatMap((g) => (g ? [g] : [])) };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Shares</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function SharesPage({ loaderData }: Route.ComponentProps) {
  const nowMs = useNowMs() || Date.now();
  const { revalidate } = useRevalidator();
  if (isSignedOut(loaderData)) return <SignInCard />;
  const { groups } = loaderData;
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <TreeButton />
        <SharesBreadcrumb
          trail={[
            { label: "Estate", to: "/estate" },
            { label: "Shares", to: SHARES_ADDRESS },
          ]}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Shares</h1>
        {groups.length > 0 ? (
          <div className="ml-auto">
            <RescanButton instance={null} onDone={revalidate} />
          </div>
        ) : null}
      </div>
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No storage is configured. Set IP_STORAGE_FILE (see docs/storage.md) to see shares here.
        </p>
      ) : null}
      {groups.map((g) => (
        <Card key={g.instance.name} data-instance={g.instance.name}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-3">
              <h2 className="mono text-lg">
                <Link to={instanceAddress(g.instance.name)} className="hover:underline">
                  {g.instance.name}
                </Link>
              </h2>
              <span className="ml-auto">
                <RescanButton instance={g.instance.name} onDone={revalidate} />
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <InstanceSummary instance={g.instance} note={g.note} stale={g.stale} nowMs={nowMs} />
            <ShareEntriesTable
              instance={g.instance.name}
              entries={g.entries}
              onChanged={revalidate}
            />
          </CardContent>
        </Card>
      ))}
    </section>
  );
}
