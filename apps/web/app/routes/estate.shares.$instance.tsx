import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Link, useRevalidator } from "react-router";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import {
  AddShareForm,
  InstanceSummary,
  RescanButton,
  ShareEntriesTable,
  SharesBreadcrumb,
} from "~/components/storage/share-parts";
import { getInstanceShares, isSignedOut, loadSignedIn } from "~/lib/api";
import { instanceAddress, SHARES_ADDRESS } from "~/lib/storage";
import { useNowMs } from "~/lib/use-now";
import { shareInstanceView } from "~/lib/views";
import type { Route } from "./+types/estate.shares.$instance";

export const handle = { view: shareInstanceView };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Shares of ${params.instance} - infra-plane` }];
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => ({
    instance: params.instance,
    shares: await getInstanceShares(params.instance),
  }));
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

export default function InstanceSharesPage({ loaderData }: Route.ComponentProps) {
  const nowMs = useNowMs() || Date.now();
  const { revalidate } = useRevalidator();
  if (isSignedOut(loaderData)) return <SignInCard />;
  const { instance, shares } = loaderData;
  const trail = [
    { label: "Estate", to: "/estate" },
    { label: "Shares", to: SHARES_ADDRESS },
    { label: instance, to: instanceAddress(instance) },
  ];
  if (!shares) {
    return (
      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <TreeButton />
          <SharesBreadcrumb trail={trail} />
        </div>
        <h1 className="text-2xl font-semibold">Storage instance not found</h1>
        <p className="text-sm text-muted-foreground">
          No storage instance {instance} is configured.
        </p>
        <Link to={SHARES_ADDRESS} className="text-sm underline">
          Back to Shares
        </Link>
      </section>
    );
  }
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <TreeButton />
        <SharesBreadcrumb trail={trail} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mono text-2xl font-semibold">{instance}</h1>
        <div className="ml-auto">
          <RescanButton instance={instance} onDone={revalidate} />
        </div>
      </div>
      <InstanceSummary
        instance={shares.instance}
        note={shares.note}
        stale={shares.stale}
        nowMs={nowMs}
      />
      <ShareEntriesTable instance={instance} entries={shares.entries} onChanged={revalidate} />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Add a share</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Declare a shared folder you expect on this NAS. If the read account cannot see it, it is
            listed as not visible with the reason. infra-plane never changes the NAS.
          </p>
          <AddShareForm instances={[instance]} instance={instance} onAdded={revalidate} />
        </CardContent>
      </Card>
    </section>
  );
}
