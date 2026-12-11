import { useOutletContext } from "react-router";
import { EntityHealthTab } from "~/components/health/entity-health";
import type { ServiceLayoutData } from "~/lib/service-layout";
import { serviceTabView } from "~/lib/views";

export const handle = { view: serviceTabView("health") };

export function meta({ params }: { params: { service?: string } }) {
  return [{ title: `Service ${params.service ?? ""} health - infra-plane` }];
}

// The layout already read the entity's health: checks placed on the service itself, else on the
// stack, host or VM it runs on (the same order as the Monitored column).
export default function ServiceHealthTab() {
  const { health } = useOutletContext<ServiceLayoutData>();
  if (!health) {
    return <p className="text-sm text-muted-foreground">No checks cover this service.</p>;
  }
  return <EntityHealthTab loaderData={health} />;
}
