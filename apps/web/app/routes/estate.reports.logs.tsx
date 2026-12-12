import { LogsReport } from "~/components/logs/logs-report";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { getInventory, getLogStore, getRuntimeHosts, isSignedOut, loadSignedIn } from "~/lib/api";
import { logsReportView } from "~/lib/views";
import type { Route } from "./+types/estate.reports.logs";

export const handle = { view: logsReportView };

export function meta(_: Route.MetaArgs) {
  return [{ title: "Logs - infra-plane" }];
}

// The store's own view, and the entity keys the entities field offers (a failed read leaves them out).
export async function clientLoader() {
  return loadSignedIn(async () => {
    const [store, inventory, hosts] = await Promise.all([
      getLogStore(),
      getInventory().catch(() => null),
      getRuntimeHosts().catch(() => []),
    ]);
    const suggestions = [
      ...hosts.flatMap((h) => h.stacks.map((s) => `stack:${h.name}/${s.name}`)),
      ...(inventory?.vms.map((v) => `vm:${v.vmid}`) ?? []),
      ...(inventory?.nodes.map((n) => `node:${n.name}`) ?? []),
    ];
    return { store, suggestions };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Logs</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function LogsReportPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  const { store, suggestions } = loaderData;
  return (
    <>
      <TreeButton />
      {store ? (
        <LogsReport store={store} suggestions={suggestions} />
      ) : (
        <section className="space-y-2">
          <h1 className="text-2xl font-semibold">Logs</h1>
          <p className="text-sm text-muted-foreground">
            No log store is configured. See docs/logs.md.
          </p>
        </section>
      )}
    </>
  );
}
