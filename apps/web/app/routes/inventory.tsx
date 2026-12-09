import { useEffect, useState } from "react";
import { Badge } from "~/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";
import { getInventory, type Inventory, type InventoryVm } from "~/lib/api";
import type { Route } from "./+types/inventory";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Inventory - infra-plane" }];
}

// The page loads in the browser only: the server renders HydrateFallback, and the live event
// stream opens in an effect, so the server render never touches EventSource or window.
export async function clientLoader(): Promise<Inventory> {
  return getInventory();
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">Inventory</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

const GiB = 1024 ** 3;

function formatBytes(bytes: number): string {
  if (bytes >= GiB) return `${(bytes / GiB).toFixed(1)} GiB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MiB`;
  return `${Math.round(bytes / 1024)} KiB`;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function formatAgo(iso: string, nowMs: number): string {
  const seconds = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 1000));
  return `${formatDuration(seconds)} ago`;
}

function StatusBadge({ status }: { status: InventoryVm["status"] }) {
  if (status === "running") {
    return <Badge className="bg-green-600 text-white">running</Badge>;
  }
  if (status === "stopped") return <Badge variant="secondary">stopped</Badge>;
  return <Badge variant="outline">{status}</Badge>;
}

/** Placeholder for the lifecycle actions of a later task. Renders nothing while data is stale. */
function VmActions({ stale }: { vm: InventoryVm; stale: boolean }) {
  if (stale) return null;
  return null;
}

function useLiveInventory(initial: Inventory): Inventory {
  const [inventory, setInventory] = useState(initial);
  useEffect(() => {
    const source = new EventSource("/api/inventory/events");
    const onMessage = (event: MessageEvent<string>) => {
      setInventory(JSON.parse(event.data) as Inventory);
    };
    source.addEventListener("snapshot", onMessage as EventListener);
    source.addEventListener("change", onMessage as EventListener);
    return () => source.close();
  }, []);
  return inventory;
}

export default function InventoryPage({ loaderData }: Route.ComponentProps) {
  const inventory = useLiveInventory(loaderData);
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const { nodes, vms, stale, confirmedAt } = inventory;
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Inventory</h1>

      {stale ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          Hypervisor unreachable — showing data last confirmed{" "}
          {confirmedAt ? (nowMs > 0 ? formatAgo(confirmedAt, nowMs) : confirmedAt) : "never"}
        </p>
      ) : null}

      {nodes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No nodes reported.</p>
      ) : null}

      {nodes.map((node) => {
        const nodeVms = vms.filter((v) => v.node === node.name);
        return (
          <Card key={node.id}>
            <CardHeader className="flex flex-row items-center gap-2">
              <CardTitle>{node.name}</CardTitle>
              <Badge variant={node.status === "online" ? "secondary" : "outline"}>
                {node.status}
              </Badge>
            </CardHeader>
            <CardContent>
              {nodeVms.length === 0 ? (
                <p className="text-sm text-muted-foreground">No VMs on this node.</p>
              ) : (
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
                    {nodeVms.map((vm) => (
                      <TableRow key={vm.vmid}>
                        <TableCell className="font-medium">{vm.name}</TableCell>
                        <TableCell className="font-mono">{vm.vmid}</TableCell>
                        <TableCell className="space-x-1">
                          <StatusBadge status={vm.status} />
                          {vm.lock ? <Badge variant="outline">locked: {vm.lock}</Badge> : null}
                        </TableCell>
                        <TableCell>
                          {vm.status === "running"
                            ? `${((vm.cpu.used * 100) / Math.max(1, vm.cpu.count)).toFixed(1)}% of ${vm.cpu.count} ${vm.cpu.count === 1 ? "core" : "cores"}`
                            : `${vm.cpu.count} ${vm.cpu.count === 1 ? "core" : "cores"}`}
                        </TableCell>
                        <TableCell>
                          {formatBytes(vm.memory.used)} / {formatBytes(vm.memory.max)}
                        </TableCell>
                        <TableCell>{formatBytes(vm.disk.max)}</TableCell>
                        <TableCell>
                          {vm.status === "running" ? formatDuration(vm.uptimeSec) : "-"}
                        </TableCell>
                        <TableCell className="text-right">
                          <VmActions vm={vm} stale={stale} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}
