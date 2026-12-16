import { SNAPSHOT_DELETE_MAX_NAMES } from "@infra-plane/contracts";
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
import { formatAgo } from "@infra-plane/ui/lib/format";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { RunRequest } from "~/components/command-bar/run-request";
import { useCsrf } from "~/components/vm-actions";
import { createPlan, formatTime, type PlanAction, planPath, type SnapshotList } from "~/lib/api";

/** The VM's snapshots, with roll back and the new-snapshot form. Each action opens a plan. */
export function VmSnapshots({
  vm,
  stale,
  snapshots,
  snapshotError,
  nowMs = Date.now(),
}: {
  vm: { vmid: number; name: string; status: string; lock: string | null };
  stale: boolean;
  snapshots: SnapshotList | null;
  snapshotError: string | null;
  nowMs?: number;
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
  const all = snapshots?.snapshots ?? [];
  const mine = all.filter((s) => !s.safety);
  const safetyRows = all.filter((s) => s.safety);
  const pastRule = safetyRows.filter((s) => s.pastKeepRule).map((s) => s.name);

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

      {snapshotError ? (
        <Card role="region" aria-label="Snapshots">
          <CardHeader>
            <CardTitle>
              <h2>Snapshots</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p role="alert" className="text-sm text-destructive">
              Could not list snapshots. {snapshotError}
            </p>
          </CardContent>
        </Card>
      ) : snapshots ? (
        <>
          <Card role="region" aria-label="Snapshots">
            <CardHeader>
              <CardTitle>
                <h2>Snapshots</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {snapshots.snapshots.length === 0 ? (
                <p className="text-sm text-muted-foreground">This VM has no snapshots.</p>
              ) : mine.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  This VM has no snapshots of its own.
                </p>
              ) : (
                <SnapshotTable
                  rows={mine}
                  safety={false}
                  canChange={canChange}
                  busy={busy}
                  nowMs={nowMs}
                  onRollback={(n) => void plan("snapshot.rollback", { name: n })}
                  onDelete={(n) => void plan("snapshot.delete", { names: [n] })}
                />
              )}
            </CardContent>
          </Card>

          <Card role="region" aria-label="Safety snapshots">
            <CardHeader>
              <CardTitle>
                <h2>Safety snapshots</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {safetyRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  This VM has no safety snapshots. To clean them up on a schedule, add a schedule
                  for Propose safety snapshot clean-up on{" "}
                  <Link to="/agents" className="underline underline-offset-2">
                    Automation
                  </Link>
                  .
                </p>
              ) : (
                <>
                  <SnapshotTable
                    rows={safetyRows}
                    safety
                    canChange={canChange}
                    busy={busy}
                    nowMs={nowMs}
                    onRollback={(n) => void plan("snapshot.rollback", { name: n })}
                    onDelete={(n) => void plan("snapshot.delete", { names: [n] })}
                  />
                  {canChange && pastRule.length > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void plan("snapshot.delete", {
                          names: pastRule.slice(0, SNAPSHOT_DELETE_MAX_NAMES),
                        })
                      }
                    >
                      Plan clean-up
                    </Button>
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}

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

function SnapshotTable({
  rows,
  safety,
  canChange,
  busy,
  nowMs,
  onRollback,
  onDelete,
}: {
  rows: SnapshotList["snapshots"];
  safety: boolean;
  canChange: boolean;
  busy: boolean;
  nowMs: number;
  onRollback: (name: string) => void;
  onDelete: (name: string) => void;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Taken</TableHead>
          {safety ? <TableHead>Age</TableHead> : <TableHead>Description</TableHead>}
          <TableHead>Memory</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((s) => (
          <TableRow key={s.name}>
            <TableCell className="mono">{s.name}</TableCell>
            <TableCell>{formatTime(s.takenAt)}</TableCell>
            {safety ? (
              <TableCell>
                {formatAgo(s.takenAt, nowMs)}
                {s.planId ? (
                  <>
                    {" "}
                    <Link to={planPath(s.planId)} className="underline underline-offset-2">
                      Open the plan
                    </Link>
                  </>
                ) : null}
                {s.pastKeepRule ? (
                  <span className="block text-xs text-muted-foreground">past the keep rule</span>
                ) : null}
              </TableCell>
            ) : (
              <TableCell className="whitespace-pre-wrap">{s.description}</TableCell>
            )}
            <TableCell>{s.includesMemory ? "yes" : "no"}</TableCell>
            <TableCell className="space-x-2 text-right">
              {canChange ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    aria-label={`Roll back to ${s.name}`}
                    onClick={() => onRollback(s.name)}
                  >
                    Roll back
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    aria-label={`Delete ${s.name}`}
                    onClick={() => onDelete(s.name)}
                  >
                    Delete
                  </Button>
                </>
              ) : null}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
