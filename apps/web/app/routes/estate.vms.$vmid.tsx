import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Link, Outlet } from "react-router";
import { ExplainButton } from "~/components/explain-button";
import { nodePath } from "~/components/node-vms";
import { EntityFrame } from "~/components/shell/entity-frame";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { VmActions } from "~/components/vm-actions";
import { ConsoleAction } from "~/components/vm-console";
import {
  getBackupCapabilities,
  getBackups,
  getInventory,
  getLogStore,
  getRuntimeHosts,
  getStorageForecast,
  isSignedOut,
  listAgentRuntimes,
  loadSignedIn,
} from "~/lib/api";
import { hasHealthContent, loadEntityHealthOrNull } from "~/lib/health";
import { hasHygieneContent, loadHygieneOrNull } from "~/lib/hygiene";
import { getRunbooks } from "~/lib/runbooks";
import { stackFlagPill } from "~/lib/runtime";
import { vmView } from "~/lib/views";
import type { VmLayoutData, VmStackRow } from "~/lib/vm-layout";
import { getVmCapabilities } from "~/lib/vm-resources";
import type { Route } from "./+types/estate.vms.$vmid";

export const handle = { view: vmView, assist: "estate.vm" as const };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `VM ${params.vmid} - infra-plane` }];
}

// The VM's frame: its header and tab list. Each tab is a child route (lib/entity-tabs.ts). A tab
// shows only when the VM has something to show on it, so the loader reports the tab ids.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    const [
      inventory,
      canBackUp,
      subjects,
      hosts,
      hasAgentRuntime,
      health,
      diskForecast,
      hygiene,
      logStore,
      caps,
      runbooks,
    ] = await Promise.all([
      getInventory(),
      getBackupCapabilities().then(
        (c) => c.backupsCreate,
        () => false,
      ),
      // A VM is a backup subject once the backups list names it; a failed read hides the tab.
      getBackups().then(
        (b) => b.subjects.map((s) => s.subject.key),
        () => [] as string[],
      ),
      // Without a runtime (none configured, or a failed read) the VM simply has no stacks.
      getRuntimeHosts().catch(() => []),
      // A failed read means no runtime is offered: the button then says so.
      listAgentRuntimes().then(
        (l) => l.runtimes.some((r) => r.revokedAt === null),
        () => false,
      ),
      // The Health tab shows only when something reports on the VM (SPEC 7.2); a failed read hides it.
      loadEntityHealthOrNull(`vm:${params.vmid}`),
      // The disk forecast shows where samples exist (spec 060); no storage or a failed read hides it.
      getStorageForecast(`vm:${params.vmid}/disk`).catch(() => null),
      // Collected host hygiene also fills the tab (spec 048); a failed read leaves it to health.
      loadHygieneOrNull(`vm:${params.vmid}`),
      // The Logs tab shows only when a log store exists (spec 061).
      getLogStore(),
      // What the adapter offers (spec 062): the Resources tab and the Console action show only
      // where it works; a failed read hides both.
      getVmCapabilities().catch(() => null),
      // The Docs tab shows only when a runbook exists (spec 118); a failed read hides it.
      getRunbooks().then(
        (l) => l.runbooks.length > 0,
        () => false,
      ),
    ]);
    const vm = inventory.vms.find((v) => String(v.vmid) === params.vmid) ?? null;
    const tabs = vm
      ? [
          "overview",
          "snapshots",
          ...(caps?.resources ? ["resources"] : []),
          ...(hasHealthContent(health) || hasHygieneContent(hygiene) ? ["health"] : []),
          "changes",
          ...(logStore ? ["logs"] : []),
          ...(runbooks ? ["docs"] : []),
          ...(subjects.includes(`vm:${vm.vmid}`) ? ["backups"] : []),
        ]
      : [];
    const stacks: VmStackRow[] = vm
      ? hosts
          .filter((h) => h.vmid === vm.vmid)
          .flatMap((h) =>
            h.stacks.map((summary) => ({
              ...summary,
              host: h.name,
              reachable: h.reachable,
              flag: stackFlagPill(h, summary),
            })),
          )
      : [];
    return {
      vm,
      stacks,
      stale: inventory.stale,
      confirmedAt: inventory.confirmedAt,
      vmid: params.vmid,
      canBackUp,
      tabs,
      hasAgentRuntime,
      canConsole: caps?.console === true,
      diskForecast,
    };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">VM</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function VmLayout({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  const {
    vm,
    stale,
    confirmedAt,
    vmid,
    canBackUp,
    tabs,
    stacks,
    hasAgentRuntime,
    canConsole,
    diskForecast,
  } = loaderData;

  if (!vm) {
    return (
      <section className="space-y-4">
        <TreeButton />
        <h1 className="text-2xl font-semibold">VM not found</h1>
        <p className="text-sm text-muted-foreground">No VM with id {vmid} is in the inventory.</p>
        <Link to="/estate" className="text-sm underline">
          Back to Estate
        </Link>
      </section>
    );
  }

  const context: VmLayoutData = {
    vm,
    stale,
    confirmedAt,
    canBackUp,
    stacks,
    hasAgentRuntime,
    canConsole,
    diskForecast,
  };
  return (
    <div className="space-y-6">
      <EntityFrame
        kind="vm"
        mapKey={`vm:${vm.vmid}`}
        base={`/estate/vms/${vm.vmid}`}
        shown={tabs}
        breadcrumb={[
          { label: "Estate", to: "/estate" },
          { label: vm.node, to: nodePath(vm.node) },
          { label: vm.name, to: `/estate/vms/${vm.vmid}` },
        ]}
        name={vm.name}
        pills={
          <>
            <span className="mono text-sm text-muted-foreground">VMID {vm.vmid}</span>
            <StatusBadge
              family="VM"
              state={vm.status}
              stale={stale ? { confirmedAt, nowMs: Date.now() } : undefined}
            />
            {vm.lock ? (
              <StatusBadge family="VM lock" state="locked" detail={vm.lock} />
            ) : (
              <StatusBadge family="VM lock" state="unlocked" />
            )}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ExplainButton kind="VM" name={vm.name} />
            <ConsoleAction vm={vm} canConsole={canConsole} />
            <VmActions vm={vm} stale={stale} showDetails={false} canBackUp={canBackUp} />
          </div>
        }
      >
        {stale ? (
          <p
            role="alert"
            className="rounded-md border border-destructive p-3 text-sm text-destructive"
          >
            Hypervisor unreachable. Changes are disabled until it responds.
          </p>
        ) : null}
      </EntityFrame>
      <Outlet context={context} />
    </div>
  );
}
