import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Link, Outlet } from "react-router";
import { EntityTabList } from "~/components/entity-tab-list";
import { nodePath } from "~/components/node-vms";
import { SignInCard } from "~/components/sign-in-card";
import { getBackupCapabilities, getInventory, isSignedOut, loadSignedIn } from "~/lib/api";
import type { NodeLayoutData } from "~/lib/node-layout";
import type { Route } from "./+types/estate.nodes.$node";

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Node ${params.node} - infra-plane` }];
}

// The node's frame: its header and tab list; each tab is a child route (lib/entity-tabs.ts).
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    const [inventory, canBackUp] = await Promise.all([
      getInventory(),
      getBackupCapabilities().then(
        (c) => c.backupsCreate,
        () => false,
      ),
    ]);
    const node = inventory.nodes.find((n) => n.name === params.node) ?? null;
    return { node, inventory, canBackUp, name: params.node, tabs: node ? ["overview"] : [] };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Node</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function NodeLayout({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  const { node, inventory, canBackUp, name, tabs } = loaderData;
  if (!node) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">Node not found</h1>
        <p className="text-sm text-muted-foreground">No node named {name} is in the inventory.</p>
        <Link to="/estate" className="text-sm underline">
          Back to Estate
        </Link>
      </section>
    );
  }
  const context: NodeLayoutData = { node, inventory, canBackUp };
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{node.name}</h1>
        <StatusBadge family="Node" state={node.status} />
      </div>
      <EntityTabList kind="node" base={nodePath(node.name)} shown={tabs} />
      <Outlet context={context} />
    </section>
  );
}
