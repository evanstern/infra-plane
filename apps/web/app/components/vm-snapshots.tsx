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
import { useNavigate } from "react-router";
import { RunRequest } from "~/components/command-bar/run-request";
import { useCsrf } from "~/components/vm-actions";
import { createPlan, formatTime, type PlanAction, planPath, type SnapshotList } from "~/lib/api";

/** The VM's snapshots, with roll back and the new-snapshot form. Each action opens a plan. */
export function VmSnapshots({
  vm,
  stale,
  snapshots,
  snapshotError,
}: {
  vm: { vmid: number; name: string; status: string; lock: string | null };
  stale: boolean;
  snapshots: SnapshotList | null;
  snapshotError: string | null;
}) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [includeMemory, setIncludeMemory] = useState(false);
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
    <div className="space-y-6">
      <RunRequest
        entity={{
          kind: "vm",
          name: vm.name,
          to: `/estate/vms/${vm.vmid}`,
          vm: { vmid: vm.vmid, status: vm.status, lock: vm.lock, stale, canBackUp: false },
        }}
        ids={["snapshot"]}
      />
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
                  data-run="snapshot"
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
    </div>
  );
}
