import { useOutletContext } from "react-router";
import { EntityHealthTab } from "~/components/health/entity-health";
import { ExpirySection } from "~/components/health/expiry-section";
import type { ServiceLayoutData } from "~/lib/service-layout";
import { placementEntityKey } from "~/lib/services";
import { useNowMs } from "~/lib/use-now";
import { serviceTabView } from "~/lib/views";

export const handle = { view: serviceTabView("health") };

export function meta({ params }: { params: { service?: string } }) {
  return [{ title: `Service ${params.service ?? ""} health - infra-plane` }];
}

// The layout already read the entity's health: checks placed on the service itself, else on the
// stack, host or VM it runs on (the same order as the Monitored column).
export default function ServiceHealthTab() {
  const { health, name, entry } = useOutletContext<ServiceLayoutData>();
  const nowMs = useNowMs() || Date.now();
  // What expires on the service itself, or on the place it runs on (spec 065 D4, D10).
  const place = entry ? placementEntityKey(entry.placement) : null;
  const expiryEntity = [`service:${name}`, ...(place ? [place] : [])];
  if (!health) {
    return (
      <div className="space-y-6">
        <p className="text-sm text-muted-foreground">No checks cover this service.</p>
        <ExpirySection entity={expiryEntity} nowMs={nowMs} />
      </div>
    );
  }
  return <EntityHealthTab loaderData={health} expiryEntity={expiryEntity} />;
}
