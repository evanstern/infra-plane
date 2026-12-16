import { Link, Outlet } from "react-router";
import { NeedsYou } from "~/components/needs-you";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { StackHead } from "~/components/stack-head";
import {
  getInventory,
  getLogStore,
  getRuntimeHosts,
  getStackDetail,
  getStackDrift,
  isSignedOut,
  loadSignedIn,
} from "~/lib/api";
import { hasDependencyEdges, loadDependenciesOrNull } from "~/lib/dependencies";
import { loadDeploysOrNull } from "~/lib/deploys";
import { loadConfigCheckOrNull, loadReconcileOrNull } from "~/lib/drift-checks";
import { hasHealthContent, loadEntityHealthOrNull } from "~/lib/health";
import { loadImageUpdatesOrNull, updatesForStack } from "~/lib/image-updates";
import { loadNeedsYou } from "~/lib/needs-you";
import { parseStackKey, stackFlagPill } from "~/lib/runtime";
import { hasSecretRows, loadSecretsOrNull } from "~/lib/secrets";
import type { StackLayoutData } from "~/lib/stack-layout";
import { stackTabFlags, updateNeeds } from "~/lib/stack-overview";
import type { TreeFlag } from "~/lib/tree";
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
        flags: {} as Record<string, TreeFlag>,
        needsYou: [] as Awaited<ReturnType<typeof loadNeedsYou>>,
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
      needsYou,
      drift,
      configCheck,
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
      // The entity's open Inbox items for "Needs you"; a failed read shows none (spec 142).
      loadNeedsYou(`stack:${key}`),
      // The Changes tab's dot: drift found, by the three-way view or the latest check (spec 161).
      getStackDrift(parsed.host, parsed.stack).catch(() => null),
      loadConfigCheckOrNull(parsed.host, parsed.stack),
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
      needsYou,
      flags: stackTabFlags({ health, drift, config: configCheck }),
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
    needsYou = [],
    flags = {},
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
  return (
    <div className="space-y-6">
      <StackHead
        host={host}
        detail={detail}
        vm={vm}
        flag={flag}
        tabs={tabs}
        deploys={deploys}
        entityKey={key}
        needsYou={<NeedsYou items={needsYou} updates={updateNeeds(updates)} />}
        flags={flags}
      />
      <Outlet context={context} />
    </div>
  );
}
