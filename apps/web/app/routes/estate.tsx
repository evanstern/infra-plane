import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import { NodeVmTable, nodePath } from "~/components/node-vms";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import {
  getBackupCapabilities,
  getInventory,
  isSignedOut,
  loadSignedIn,
  type SignedOut,
} from "~/lib/api";
import { useLiveInventory, useNowMs } from "~/lib/live-inventory";
import { estateView } from "~/lib/views";
import type { Route } from "./+types/estate";

export const handle = { view: estateView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Estate - infra-plane" }];
}

// The page loads in the browser only: the server renders HydrateFallback, and the live event
// stream opens in an effect, so the server render never touches EventSource or window.
export async function clientLoader() {
  return loadSignedIn(async () => {
    const [inventory, canBackUp] = await Promise.all([
      getInventory(),
      // Without the capability the button stays hidden; a failed read must not break the page.
      getBackupCapabilities().then(
        (c) => c.backupsCreate,
        () => false,
      ),
    ]);
    return { ...inventory, canBackUp };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Estate</h1>
      <nav aria-label="Reports" className="flex gap-4 text-sm">
        <Link to="/estate/reports/backups" className="underline-offset-2 hover:underline">
          Backups report
        </Link>
        <Link to="/estate/reports/health" className="underline-offset-2 hover:underline">
          Health report
        </Link>
      </nav>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function EstatePage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <EstateView loaderData={loaderData} />;
}

function EstateView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const { canBackUp, ...initial } = loaderData;
  const inventory = useLiveInventory(initial);
  const nowMs = useNowMs();

  const { nodes, vms, stale, confirmedAt } = inventory;
  // The page renders in the browser only, so reading the clock here never reaches a server render.
  const staleInfo = { confirmedAt, nowMs: nowMs || Date.now() };
  return (
    <section className="space-y-6">
      <TreeButton />
      <h1 className="text-2xl font-semibold">Estate</h1>

      {stale ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          Hypervisor unreachable — showing data last confirmed{" "}
          {confirmedAt ? (nowMs > 0 ? formatAgo(confirmedAt, nowMs) : confirmedAt) : "never"}
        </p>
      ) : null}

      {nodes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No nodes reported.</p>
      ) : null}

      {nodes.map((node) => (
        <Card key={node.id}>
          <CardHeader className="flex flex-row items-center gap-2">
            <CardTitle>
              <Link to={nodePath(node.name)} className="underline-offset-2 hover:underline">
                {node.name}
              </Link>
            </CardTitle>
            <StatusBadge family="Node" state={node.status} />
          </CardHeader>
          <CardContent>
            <NodeVmTable
              vms={vms.filter((v) => v.node === node.name)}
              stale={stale}
              staleInfo={staleInfo}
              canBackUp={canBackUp}
            />
          </CardContent>
        </Card>
      ))}
    </section>
  );
}
