import { Link, Outlet } from "react-router";
import { StackDeployAction } from "~/components/deploy/stack-deploy-action";
import { ExplainButton } from "~/components/explain-button";
import { nodePath, vmPath } from "~/components/node-vms";
import { Pill } from "~/components/pill";
import { EntityFrame } from "~/components/shell/entity-frame";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { WorkloadActions } from "~/components/workload-actions";
import {
  getInventory,
  getLogStore,
  getRuntimeHosts,
  getStackDetail,
  isSignedOut,
  loadSignedIn,
} from "~/lib/api";
import { hasDependencyEdges, loadDependenciesOrNull } from "~/lib/dependencies";
import { loadDeploysOrNull } from "~/lib/deploys";
import { loadReconcileOrNull } from "~/lib/drift-checks";
import { hasHealthContent, loadEntityHealthOrNull } from "~/lib/health";
import { loadImageUpdatesOrNull, updatesForStack } from "~/lib/image-updates";
import { parseStackKey, stackAddress, stackFlagPill } from "~/lib/runtime";
import { hasSecretRows, loadSecretsOrNull } from "~/lib/secrets";
import type { StackLayoutData } from "~/lib/stack-layout";
import { stackView } from "~/lib/views";
import type { Route } from "./+types/estate.stacks.$stack";

export const handle = { view: stackView };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Stack ${params.stack} - infra-plane` }];
}

// The stack's frame: its header and tab list. Each tab is a child route (lib/entity-tabs.ts). The
// key in the address is `<host>/<stack>`, URL-encoded. Logs shows only on a host that can read logs.
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    const key = params.stack;
    const parsed = parseStackKey(key);
    if (!parsed) {
      return {
        key,
        host: null,
        detail: null,
        vm: null,
        logStore: null,
        deploys: null,
        reconcile: null,
        updates: null,
        tabs: [] as string[],
      };
    }
    const [
      hosts,
      detail,
      inventory,
      health,
      deps,
      logStore,
      secrets,
      deploys,
      reconcile,
      imageUpdates,
    ] = await Promise.all([
      getRuntimeHosts(),
      getStackDetail(parsed.host, parsed.stack),
      getInventory().catch(() => null),
      // The Health tab shows only when something reports on the stack (SPEC 7.2).
      loadEntityHealthOrNull(`stack:${key}`),
      // The Dependencies tab shows only when the stack has an edge (spec 055).
      loadDependenciesOrNull(`stack:${key}`),
      // With a log store the Logs tab reads it (spec 061); none: the tab reads the runtime.
      getLogStore(),
      // The Secrets tab shows only when the stack has a secret row (spec 057).
      loadSecretsOrNull(key),
      // Deploy shows only where a runner serves the stack (spec 058).
      loadDeploysOrNull(parsed.host, parsed.stack),
      // The Reconcile switch shows only where scheduled drift checks run (spec 073).
      loadReconcileOrNull(parsed.host, parsed.stack),
      // The Updates section shows only where an image-update source is configured (spec 075).
      loadImageUpdatesOrNull(),
    ]);
    const host = hosts.find((h) => h.name === parsed.host) ?? null;
    const vm = inventory?.vms.find((v) => v.vmid === host?.vmid) ?? null;
    const known = host !== null && detail !== null;
    return {
      key,
      host,
      detail,
      vm: vm ? { vmid: vm.vmid, name: vm.name, node: vm.node } : null,
      logStore,
      deploys,
      reconcile,
      // A read with no source configured has no sources; the section is then left out.
      updates:
        imageUpdates !== null && imageUpdates.sources.length > 0
          ? updatesForStack(imageUpdates.findings, parsed.host, parsed.stack)
          : null,
      tabs: known
        ? [
            "overview",
            ...(hasHealthContent(health) ? ["health"] : []),
            "changes",
            ...(hasDependencyEdges(deps) ? ["dependencies"] : []),
            ...(hasSecretRows(secrets) ? ["secrets"] : []),
            ...(host.capabilities.logs || logStore ? ["logs"] : []),
          ]
        : [],
    };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Stack</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function StackLayout({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  const {
    key,
    host,
    detail,
    vm,
    tabs,
    deploys = null,
    reconcile = null,
    updates = null,
  } = loaderData;
  const logStore = "logStore" in loaderData ? loaderData.logStore : null;

  if (!host || !detail) {
    return (
      <section className="space-y-4">
        <TreeButton />
        <h1 className="text-2xl font-semibold">Stack not found</h1>
        <p className="text-sm text-muted-foreground">
          No stack {key} is reported by a runtime host.
        </p>
        <Link to="/estate" className="text-sm underline">
          Back to Estate
        </Link>
      </section>
    );
  }

  const summary = host.stacks.find((s) => s.name === detail.name);
  const flag = summary ? stackFlagPill(host, summary) : null;
  const base = stackAddress(host.name, detail.name);
  const context: StackLayoutData = {
    host,
    detail,
    vm,
    key,
    logStore,
    deploys,
    reconcile,
    updates,
  };
  // A single-workload stack gets its workload's actions in the header (spec 044, US3).
  const only = detail.workloads.length === 1 ? detail.workloads[0] : undefined;
  return (
    <div className="space-y-6">
      <EntityFrame
        kind="stack"
        mapKey={`stack:${key}`}
        base={base}
        shown={tabs}
        breadcrumb={[
          { label: "Estate", to: "/estate" },
          ...(vm
            ? [
                { label: vm.node, to: nodePath(vm.node) },
                { label: vm.name, to: vmPath(vm.vmid) },
              ]
            : []),
          { label: detail.name, to: base },
        ]}
        name={detail.name}
        pills={
          <>
            <span className="mono text-sm text-muted-foreground">on {host.name}</span>
            {flag ? <Pill spec={flag} /> : null}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ExplainButton kind="stack" name={detail.name} />
            <StackDeployAction host={host.name} stack={detail.name} deploys={deploys} />
            {only ? <WorkloadActions host={host} workload={only} /> : null}
          </div>
        }
      />
      <Outlet context={context} />
    </div>
  );
}
