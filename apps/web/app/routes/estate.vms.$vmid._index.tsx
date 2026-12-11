import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { formatDuration } from "@infra-plane/ui/lib/format";
import { useOutletContext } from "react-router";
import { RunRequest } from "~/components/command-bar/run-request";
import { cpuText, formatBytes } from "~/lib/resources";
import type { VmLayoutData } from "~/lib/vm-layout";

// The VM's Overview tab: its state and the actions in the frame above it.
export function meta() {
  return [{ title: "VM overview - infra-plane" }];
}

export default function VmOverview() {
  const { vm, stale, canBackUp } = useOutletContext<VmLayoutData>();
  const facts: [string, string][] = [
    ["Node", vm.node],
    ["State", vm.status],
    ["Lock", vm.lock ?? "none"],
    ["CPU", cpuText(vm)],
    ["Memory", `${formatBytes(vm.memory.used)} / ${formatBytes(vm.memory.max)}`],
    ["Disk", formatBytes(vm.disk.max)],
    ["Uptime", vm.status === "running" ? formatDuration(vm.uptimeSec) : "-"],
  ];
  return (
    <div className="space-y-4">
      <RunRequest
        entity={{
          kind: "vm",
          name: vm.name,
          to: `/estate/vms/${vm.vmid}`,
          vm: { vmid: vm.vmid, status: vm.status, lock: vm.lock, stale, canBackUp },
        }}
        ids={["start", "shutdown", "reboot", "backup"]}
      />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>State</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid max-w-lg grid-cols-[8rem_1fr] gap-y-2 text-sm">
            {facts.map(([term, value]) => (
              <div key={term} className="contents">
                <dt className="text-muted-foreground">{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
