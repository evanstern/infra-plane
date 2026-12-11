import { inventorySchema } from "@infra-plane/contracts";
import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo, formatDuration } from "@infra-plane/ui/lib/format";
import { useEffect, useState } from "react";
import { SignInCard } from "~/components/sign-in-card";
import { VmActions } from "~/components/vm-actions";
import {
  getBackupCapabilities,
  getInventory,
  type Inventory,
  isSignedOut,
  loadSignedIn,
  type SignedOut,
} from "~/lib/api";
import type { Route } from "./+types/inventory";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Inventory - infra-plane" }];
}

// The page loads in the browser only: the server renders HydrateFallback, and the live event
// stream opens in an effect, so the server render never touches EventSource or window.
export async function clientLoader() {
  return loadSignedIn(async () => {
    const [inventory, canBackUp] = await Promise.all([
      getInventory(),
      // Without the capability the button stays hidden; a failed read must not break the page.
      getBackupCapabilities().then(
        (c) => c.backupsCreate,
        () => false,
      ),
    ]);
    return { ...inventory, canBackUp };
  });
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

function useLiveInventory(initial: Inventory): Inventory {
  const [inventory, setInventory] = useState(initial);
  useEffect(() => {
    const source = new EventSource("/api/inventory/events");
    const onMessage = (event: MessageEvent<string>) => {
      // A message that is not JSON, or does not match the contract, keeps the last snapshot.
      try {
        const parsed = inventorySchema.safeParse(JSON.parse(event.data));
        if (parsed.success) setInventory(parsed.data);
      } catch {
        // Not JSON: ignore.
      }
    };
    source.addEventListener("snapshot", onMessage as EventListener);
    source.addEventListener("change", onMessage as EventListener);
    return () => source.close();
  }, []);
  return inventory;
}

export default function InventoryPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <InventoryView loaderData={loaderData} />;
}

function InventoryView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const { canBackUp, ...initial } = loaderData;
  const inventory = useLiveInventory(initial);
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const { nodes, vms, stale, confirmedAt } = inventory;
  // The page renders in the browser only, so reading the clock here never reaches a server render.
  const staleInfo = { confirmedAt, nowMs: nowMs || Date.now() };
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
              <StatusBadge family="Node" state={node.status} />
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
                      <TableRow
                        key={vm.vmid}
                        className={stale ? "bg-bg-sunken text-fg-muted" : undefined}
                      >
                        <TableCell className={stale ? "italic" : "font-medium"}>
                          {vm.name}
                        </TableCell>
                        <TableCell className="mono">{vm.vmid}</TableCell>
                        <TableCell className="space-x-1">
                          <StatusBadge
                            family="VM"
                            state={vm.status}
                            stale={stale ? staleInfo : undefined}
                          />
                          {vm.lock ? (
                            <StatusBadge family="VM lock" state="locked" detail={vm.lock} />
                          ) : null}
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
                          <VmActions vm={vm} stale={stale} canBackUp={canBackUp} />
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
