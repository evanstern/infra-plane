import { EntityRunbooks } from "~/components/runbooks/entity-runbooks";
import { vmTabView } from "~/lib/views";
import type { Route } from "./+types/estate.vms.$vmid.docs";

export const handle = { view: vmTabView("docs") };

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `VM ${params.vmid} docs - infra-plane` }];
}

// The Docs tab of a VM (SPEC 7.2, spec 118): the runbooks the sources hold, each with a Run
// action that fills `entity` with this VM. The tab is listed only when a runbook exists.
export default function VMDocsTab({ params }: Route.ComponentProps) {
  return <EntityRunbooks entity={`vm:${params.vmid}`} />;
}
