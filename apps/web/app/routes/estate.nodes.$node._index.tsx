import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { formatAgo } from "@infra-plane/ui/lib/format";
import { useOutletContext } from "react-router";
import { NodeHousekeeping } from "~/components/node-housekeeping";
import { NodeVmTable } from "~/components/node-vms";
import { TemplatesSection } from "~/components/provisioning/templates-section";
import { useLiveInventory, useNowMs } from "~/lib/live-inventory";
import type { NodeLayoutData } from "~/lib/node-layout";

// The node's Overview tab: its state and its VMs (today's Inventory rows for the node).
export function meta() {
  return [{ title: "Node overview - infra-plane" }];
}

export default function NodeOverview() {
  const {
    node,
    inventory: initial,
    canBackUp,
    templates,
    housekeeping,
  } = useOutletContext<NodeLayoutData>();
  const inventory = useLiveInventory(initial);
  const nowMs = useNowMs();
  const { vms, stale, confirmedAt } = inventory;
  const staleInfo = { confirmedAt, nowMs: nowMs || Date.now() };
  return (
    <div className="space-y-6">
      {stale ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          Hypervisor unreachable — showing data last confirmed{" "}
          {confirmedAt ? (nowMs > 0 ? formatAgo(confirmedAt, nowMs) : confirmedAt) : "never"}
        </p>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>VMs on {node.name}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <NodeVmTable
            vms={vms.filter((v) => v.node === node.name)}
            stale={stale}
            staleInfo={staleInfo}
            canBackUp={canBackUp}
          />
        </CardContent>
      </Card>
      {housekeeping ? <NodeHousekeeping view={housekeeping} /> : null}
      {templates?.supported ? (
        <TemplatesSection
          node={node.name}
          templates={templates.templates}
          vmName={(vmid) => vms.find((v) => v.vmid === vmid)?.name ?? null}
        />
      ) : null}
    </div>
  );
}
