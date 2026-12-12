import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatDuration } from "@infra-plane/ui/lib/format";
import { Link, useOutletContext } from "react-router";
import { CheckVmCard } from "~/components/agents/check-vm";
import { RunRequest } from "~/components/command-bar/run-request";
import { Pill } from "~/components/pill";
import { CapacityChart } from "~/components/storage/capacity-chart";
import { cpuText, formatBytes } from "~/lib/resources";
import { stackAddress } from "~/lib/runtime";
import type { VmLayoutData } from "~/lib/vm-layout";

// The VM's Overview tab: its state and the actions in the frame above it.
export function meta() {
  return [{ title: "VM overview - infra-plane" }];
}

export default function VmOverview() {
  const { vm, stacks, stale, canBackUp, hasAgentRuntime, diskForecast } =
    useOutletContext<VmLayoutData>();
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
    <div className="space-y-6">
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
      {diskForecast && diskForecast.points.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Disk use</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <CapacityChart forecast={diskForecast} />
          </CardContent>
        </Card>
      ) : null}
      <CheckVmCard vm={vm} hasRuntime={hasAgentRuntime === true} />
      {stacks.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Stacks</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Table aria-label="Stacks">
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Host</TableHead>
                  <TableHead>Workloads</TableHead>
                  <TableHead>Flag</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stacks.map((stack) => (
                  <TableRow key={`${stack.host}/${stack.name}`}>
                    <TableCell className="mono font-medium">
                      <Link
                        to={stackAddress(stack.host, stack.name)}
                        className="underline-offset-2 hover:underline"
                      >
                        {stack.name}
                      </Link>
                    </TableCell>
                    <TableCell className="mono">{stack.host}</TableCell>
                    <TableCell>
                      {stack.running} of {stack.workloads} running
                    </TableCell>
                    <TableCell>{stack.flag ? <Pill spec={stack.flag} /> : "-"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
