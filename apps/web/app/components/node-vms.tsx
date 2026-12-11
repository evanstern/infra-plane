import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatDuration } from "@infra-plane/ui/lib/format";
import { Link } from "react-router";
import { VmActions } from "~/components/vm-actions";
import type { Inventory } from "~/lib/api";
import { cpuText, formatBytes } from "~/lib/resources";

export const nodePath = (name: string): string => `/estate/nodes/${encodeURIComponent(name)}`;
export const vmPath = (vmid: number | string): string => `/estate/vms/${vmid}`;

type Vm = Inventory["vms"][number];

/** The VMs of one node, as the Estate page and the node's Overview both show them. */
export function NodeVmTable({
  vms,
  stale,
  staleInfo,
  canBackUp,
}: {
  vms: Vm[];
  stale: boolean;
  staleInfo: { confirmedAt: Inventory["confirmedAt"]; nowMs: number };
  canBackUp: boolean;
}) {
  if (vms.length === 0) {
    return <p className="text-sm text-muted-foreground">No VMs on this node.</p>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>VMID</TableHead>
          <TableHead>State</TableHead>
          <TableHead>CPU</TableHead>
          <TableHead>Memory</TableHead>
          <TableHead>Disk</TableHead>
          <TableHead>Uptime</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {vms.map((vm) => (
          <TableRow key={vm.vmid} className={stale ? "bg-bg-sunken text-fg-muted" : undefined}>
            <TableCell className={stale ? "italic" : "font-medium"}>
              <Link to={vmPath(vm.vmid)} className="underline-offset-2 hover:underline">
                {vm.name}
              </Link>
            </TableCell>
            <TableCell className="mono">{vm.vmid}</TableCell>
            <TableCell className="space-x-1">
              <StatusBadge family="VM" state={vm.status} stale={stale ? staleInfo : undefined} />
              {vm.lock ? <StatusBadge family="VM lock" state="locked" detail={vm.lock} /> : null}
            </TableCell>
            <TableCell>{cpuText(vm)}</TableCell>
            <TableCell>
              {formatBytes(vm.memory.used)} / {formatBytes(vm.memory.max)}
            </TableCell>
            <TableCell>{formatBytes(vm.disk.max)}</TableCell>
            <TableCell>{vm.status === "running" ? formatDuration(vm.uptimeSec) : "-"}</TableCell>
            <TableCell className="text-right">
              <VmActions vm={vm} stale={stale} canBackUp={canBackUp} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
