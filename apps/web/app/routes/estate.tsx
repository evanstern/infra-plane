import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import { CoverageMatrix } from "~/components/coverage-matrix";
import { NodeVmTable, nodePath } from "~/components/node-vms";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import {
  type CatalogList,
  type Coverage,
  getBackupCapabilities,
  getCoverage,
  getInventory,
  getServices,
  isSignedOut,
  loadSignedIn,
  type SignedOut,
} from "~/lib/api";
import { useLiveInventory, useNowMs } from "~/lib/live-inventory";
import { NEW_SERVICE_ADDRESS } from "~/lib/services";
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
    const [inventory, canBackUp, catalog, coverage] = await Promise.all([
      getInventory(),
      // Without the capability the button stays hidden; a failed read must not break the page.
      getBackupCapabilities().then(
        (c) => c.backupsCreate,
        () => false,
      ),
      // A failed catalog read must not break the page: the node and VM list stays.
      getServices().catch((): CatalogList => ({ entries: [], unreadable: [] })),
      getCoverage().catch((): Coverage => ({ columns: [], rows: [], sources: [] })),
    ]);
    return { ...inventory, canBackUp, catalog, coverage };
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
        <Link to="/estate/reports/storage" className="underline-offset-2 hover:underline">
          Storage report
        </Link>
        <Link to="/estate/map" className="underline-offset-2 hover:underline">
          Dependency map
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
  const { canBackUp, catalog, coverage, ...initial } = loaderData;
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

      <ServicesSection catalog={catalog} coverage={coverage} nowMs={nowMs} />

      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold">Nodes and VMs</h2>
        <Link
          to="/estate/map"
          className="text-sm text-[var(--fg-accent)] underline-offset-2 hover:underline"
        >
          Dependency map
        </Link>
      </div>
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

/**
 * The services above the node list: the coverage matrix when the catalog has entries, else a line
 * and "Add a service". A catalog that could not be read says so, with the last read's time.
 */
function ServicesSection({
  catalog,
  coverage,
  nowMs,
}: {
  catalog: CatalogList;
  coverage: Coverage;
  nowMs: number;
}) {
  const has = coverage.rows.length > 0;
  return (
    <section aria-labelledby="services-heading" className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="services-heading" className="text-lg font-semibold">
          Services
        </h2>
        <Link
          to={NEW_SERVICE_ADDRESS}
          className="text-sm text-[var(--fg-accent)] underline-offset-2 hover:underline"
        >
          Add a service
        </Link>
      </div>
      {catalog.unreachable ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          The service catalog could not be read ({catalog.unreachable}). Showing the last read
          {catalog.readAt
            ? `, ${nowMs > 0 ? formatAgo(catalog.readAt, nowMs) : catalog.readAt}`
            : ""}
          .
        </p>
      ) : null}
      {catalog.unreadable.length > 0 ? (
        <div className="space-y-1 text-sm">
          <p className="text-muted-foreground">
            Some catalog entries could not be read and are left out.
          </p>
          <ul aria-label="Unreadable catalog entries" className="list-disc pl-5">
            {catalog.unreadable.map((u) => (
              <li key={u.sourceId}>
                <span className="mono">{u.sourceId}</span>: {u.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {has ? (
        <CoverageMatrix coverage={coverage} />
      ) : (
        <p className="text-sm text-muted-foreground">
          No services are catalogued yet. A catalogued service has a page and a row in the coverage
          matrix.
        </p>
      )}
    </section>
  );
}
