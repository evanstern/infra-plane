import { StatusBadge } from "@infra-plane/ui/components/ds/status-badge";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { Input } from "@infra-plane/ui/components/ui/input";
import { Label } from "@infra-plane/ui/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { Textarea } from "@infra-plane/ui/components/ui/textarea";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { SignInCard } from "~/components/sign-in-card";
import { useCsrf, VmActions } from "~/components/vm-actions";
import {
  createPlan,
  formatTime,
  getBackupCapabilities,
  getInventory,
  getSnapshots,
  isSignedOut,
  loadSignedIn,
  type PlanAction,
  planPath,
  type SignedOut,
  type SnapshotList,
} from "~/lib/api";
import type { Route } from "./+types/vms.$vmid";

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `VM ${params.vmid} - infra-plane` }];
}

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return loadSignedIn(async () => {
    const [inventory, canBackUp] = await Promise.all([
      getInventory(),
      getBackupCapabilities().then(
        (c) => c.backupsCreate,
        () => false,
      ),
    ]);
    const vm = inventory.vms.find((v) => String(v.vmid) === params.vmid) ?? null;
    let snapshots: SnapshotList | null = null;
    let snapshotError: string | null = null;
    if (vm) {
      try {
        snapshots = await getSnapshots(vm.vmid);
      } catch (e) {
        snapshotError = e instanceof Error ? e.message : "Unexpected error";
      }
    }
    return {
      vm,
      stale: inventory.stale,
      confirmedAt: inventory.confirmedAt,
      snapshots,
      snapshotError,
      vmid: params.vmid,
      canBackUp,
    };
  });
}
clientLoader.hydrate = true as const;

export function HydrateFallback() {
  return (
    <section>
      <h1 className="text-2xl font-semibold">VM</h1>
      <p className="mt-2 text-sm text-muted-foreground">Loading...</p>
    </section>
  );
}

export default function VmDetailPage({ loaderData }: Route.ComponentProps) {
  if (isSignedOut(loaderData)) return <SignInCard />;
  return <VmDetailView loaderData={loaderData} />;
}

function VmDetailView({
  loaderData,
}: {
  loaderData: Exclude<Route.ComponentProps["loaderData"], SignedOut>;
}) {
  const { vm, stale, confirmedAt, snapshots, snapshotError, vmid, canBackUp } = loaderData;
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [includeMemory, setIncludeMemory] = useState(false);

  if (!vm) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">VM not found</h1>
        <p className="text-sm text-muted-foreground">No VM with id {vmid} is in the inventory.</p>
        <Link to="/" className="text-sm underline">
          Back to inventory
        </Link>
      </section>
    );
  }
  const vmId = vm.vmid;

  async function plan(action: PlanAction, params: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const created = await createPlan(action, vmId, params, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  function onTake(event: React.FormEvent) {
    event.preventDefault();
    void plan("snapshot.create", { name, description, includeMemory });
  }

  const canChange = !stale && !vm.lock;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{vm.name}</h1>
        <span className="mono text-sm text-muted-foreground">VMID {vm.vmid}</span>
        <span className="text-sm text-muted-foreground">on {vm.node}</span>
        <StatusBadge
          family="VM"
          state={vm.status}
          stale={stale ? { confirmedAt, nowMs: Date.now() } : undefined}
        />
        {vm.lock ? (
          <StatusBadge family="VM lock" state="locked" detail={vm.lock} />
        ) : (
          <StatusBadge family="VM lock" state="unlocked" />
        )}
        <Link to={`/backups/${encodeURIComponent(`vm:${vm.vmid}`)}`} className="text-sm underline">
          Backups
        </Link>
        <div className="ml-auto">
          <VmActions vm={vm} stale={stale} showDetails={false} canBackUp={canBackUp} />
        </div>
      </div>

      {stale ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          Hypervisor unreachable. Changes are disabled until it responds.
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Snapshots</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {snapshotError ? (
            <p role="alert" className="text-sm text-destructive">
              Could not list snapshots. {snapshotError}
            </p>
          ) : snapshots && snapshots.snapshots.length === 0 ? (
            <p className="text-sm text-muted-foreground">This VM has no snapshots.</p>
          ) : snapshots ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Taken</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Memory</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {snapshots.snapshots.map((s) => (
                  <TableRow key={s.name}>
                    <TableCell className="mono">{s.name}</TableCell>
                    <TableCell>{formatTime(s.takenAt)}</TableCell>
                    <TableCell className="whitespace-pre-wrap">{s.description}</TableCell>
                    <TableCell>{s.includesMemory ? "yes" : "no"}</TableCell>
                    <TableCell className="text-right">
                      {canChange ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          aria-label={`Roll back to ${s.name}`}
                          onClick={() => void plan("snapshot.rollback", { name: s.name })}
                        >
                          Roll back
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </CardContent>
      </Card>

      {canChange ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>New snapshot</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={onTake} className="max-w-lg space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="snapshot-name">Name</Label>
                <Input
                  id="snapshot-name"
                  required
                  minLength={2}
                  maxLength={40}
                  pattern="[a-z][a-z0-9_\-]+"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-describedby="snapshot-name-help"
                />
                <p id="snapshot-name-help" className="text-xs text-muted-foreground">
                  Lowercase letters, digits, - and _. Starts with a letter. Rule: [a-z][a-z0-9_-]+,
                  at most 40 characters.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="snapshot-description">Description</Label>
                <Textarea
                  id="snapshot-description"
                  maxLength={1000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">Optional. At most 1000 characters.</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="snapshot-memory"
                  type="checkbox"
                  checked={includeMemory}
                  onChange={(e) => setIncludeMemory(e.target.checked)}
                />
                <Label htmlFor="snapshot-memory">Include memory</Label>
              </div>
              <Button type="submit" disabled={busy}>
                Take snapshot
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </section>
  );
}
