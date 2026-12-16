import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Link, Outlet } from "react-router";
import { ExplainButton } from "~/components/explain-button";
import { NeedsYou } from "~/components/needs-you";
import { nodePath, vmPath } from "~/components/node-vms";
import { EntityFrame } from "~/components/shell/entity-frame";
import { TreeButton } from "~/components/shell/tree-drawer";
import { SignInCard } from "~/components/sign-in-card";
import { type InboxItem, isSignedOut, loadSignedIn } from "~/lib/api";
import { serviceBrief } from "~/lib/entity-brief";
import { loadNeedsYou } from "~/lib/needs-you";
import { parseStackKey, stackAddress } from "~/lib/runtime";
import { loadServiceLayout, type ServiceLayoutData } from "~/lib/service-layout";
import { gapCells, serviceAddress } from "~/lib/services";
import { serviceView } from "~/lib/views";
import type { Route } from "./+types/estate.services.$service";

export const handle = { view: serviceView };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `Service ${params.service} - infra-plane` }];
}

// The service's frame: its header and tab list. Each tab is a child route (lib/entity-tabs.ts), and
// shows only when the layout loader found content for it (Backups, Health, Logs, Docs).
export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    const [layout, needsYou] = await Promise.all([
      loadServiceLayout(params.service),
      // The entity's open Inbox items for "Needs you"; a failed read shows none (spec 142).
      loadNeedsYou(`service:${params.service}`),
    ]);
    return { ...layout, needsYou };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Service</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function ServiceLayout({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  const { needsYou = [], ...data }: ServiceLayoutData & { needsYou?: InboxItem[] } = loaderData;
  const { name, entry, tabs, stack, vm, row } = data;

  if (!entry) {
    return (
      <section className="space-y-4">
        <TreeButton />
        <h1 className="text-2xl font-semibold">Service not found</h1>
        <p className="text-sm text-muted-foreground">No service {name} is in the catalog.</p>
        <Link to="/estate" className="text-sm underline">
          Back to Estate
        </Link>
      </section>
    );
  }

  const base = serviceAddress(name);
  const parsed = stack ? parseStackKey(stack.key) : null;
  const gaps = row ? gapCells(row).length : 0;
  const brief = serviceBrief(entry, { gaps, vm });
  return (
    <div className="space-y-6">
      <EntityFrame
        kind="service"
        mapKey={`service:${name}`}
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
          ...(stack && parsed
            ? [{ label: stack.detail.name, to: stackAddress(parsed.host, parsed.stack) }]
            : []),
          { label: name, to: base },
        ]}
        name={name}
        pills={
          <>
            {entry.displayName ? (
              <span className="text-sm text-muted-foreground">{entry.displayName}</span>
            ) : null}
            {gaps > 0 ? <StatusBadge family="Coverage" state="gap" detail={String(gaps)} /> : null}
          </>
        }
        sentence={brief.sentence}
        facts={brief.facts}
        details={brief.details}
        needsYou={<NeedsYou items={needsYou} />}
        primary={<ExplainButton kind="service" name={entry.displayName ?? name} />}
      />
      <Outlet context={data} />
    </div>
  );
}
