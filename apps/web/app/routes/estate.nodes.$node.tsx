import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Link, Outlet } from "react-router";
import { NeedsYou } from "~/components/needs-you";
import { nodePath } from "~/components/node-vms";
import { EntityFrame } from "~/components/shell/entity-frame";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import {
  getBackupCapabilities,
  getHypervisorTemplates,
  getInventory,
  getLogStore,
  getNodeHousekeeping,
  getProvisioningProfiles,
  isSignedOut,
  loadSignedIn,
} from "~/lib/api";
import { nodeBrief } from "~/lib/entity-brief";
import { hasHealthContent, loadEntityHealthOrNull } from "~/lib/health";
import { hasHygieneContent, loadHygieneOrNull } from "~/lib/hygiene";
import { loadNeedsYou } from "~/lib/needs-you";
import type { NodeLayoutData } from "~/lib/node-layout";
import { provisionPath } from "~/lib/provisioning";
import { nodeView } from "~/lib/views";
import { getVmCapabilities } from "~/lib/vm-resources";
import type { Route } from "./+types/estate.nodes.$node";

export const handle = { view: nodeView };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Node ${params.node} - infra-plane` }];
}

// The node's frame: its header and tab list; each tab is a child route (lib/entity-tabs.ts).
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    const [
      inventory,
      canBackUp,
      health,
      hygiene,
      logStore,
      templates,
      canProvision,
      housekeeping,
      caps,
      needsYou,
    ] = await Promise.all([
      getInventory(),
      getBackupCapabilities().then(
        (c) => c.backupsCreate,
        () => false,
      ),
      // The Health tab shows only when something reports on the node (SPEC 7.2); a failed read hides it.
      loadEntityHealthOrNull(`node:${params.node}`),
      // Collected host hygiene also fills the tab (spec 048); a failed read leaves it to health.
      loadHygieneOrNull(`node:${params.node}`),
      // The Logs tab shows only when a log store exists (spec 061).
      getLogStore(),
      // Templates and the "New VM" action (spec 076); a failed read leaves them out.
      getHypervisorTemplates().catch(() => null),
      getProvisioningProfiles().then(
        (r) => r.profiles.length > 0,
        () => false,
      ),
      // The Housekeeping panel on the Overview (spec 110); a failed read leaves it out.
      getNodeHousekeeping(params.node).catch(() => null),
      // The Resources tab shows only when the adapter reports node history (spec 106); a failed
      // read hides it.
      getVmCapabilities().catch(() => null),
      // The entity's open Inbox items for "Needs you"; a failed read shows none (spec 142).
      loadNeedsYou(`node:${params.node}`),
    ]);
    const node = inventory.nodes.find((n) => n.name === params.node) ?? null;
    return {
      node,
      inventory,
      canBackUp,
      templates,
      canProvision,
      housekeeping,
      name: params.node,
      needsYou,
      tabs: node
        ? [
            "overview",
            ...(hasHealthContent(health) || hasHygieneContent(hygiene) ? ["health"] : []),
            ...(caps?.nodeMetrics === true ? ["resources"] : []),
            "changes",
            ...(logStore ? ["logs"] : []),
          ]
        : [],
    };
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
  const {
    node,
    inventory,
    canBackUp,
    templates,
    canProvision,
    housekeeping,
    name,
    tabs,
    needsYou = [],
  } = loaderData;
  if (!node) {
    return (
      <section className="space-y-4">
        <TreeButton />
        <h1 className="text-2xl font-semibold">Node not found</h1>
        <p className="text-sm text-muted-foreground">No node named {name} is in the inventory.</p>
        <Link to="/estate" className="text-sm underline">
          Back to Estate
        </Link>
      </section>
    );
  }
  const brief = nodeBrief(node, inventory.vms);
  const context: NodeLayoutData = {
    node,
    inventory,
    canBackUp,
    templates,
    canProvision,
    housekeeping,
  };
  return (
    <div className="space-y-6">
      <EntityFrame
        kind="node"
        mapKey={`node:${node.name}`}
        base={nodePath(node.name)}
        shown={tabs}
        breadcrumb={[
          { label: "Estate", to: "/estate" },
          { label: node.name, to: nodePath(node.name) },
        ]}
        name={node.name}
        pills={<StatusBadge family="Node" state={node.status} />}
        sentence={brief.sentence}
        facts={brief.facts}
        details={brief.details}
        needsYou={<NeedsYou items={needsYou} />}
        primary={
          canProvision ? (
            <Button asChild size="sm">
              <Link to={provisionPath(node.name)}>New VM</Link>
            </Button>
          ) : undefined
        }
      />
      <Outlet context={context} />
    </div>
  );
}
