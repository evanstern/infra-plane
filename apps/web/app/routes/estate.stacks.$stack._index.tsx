import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatDuration, formatTime } from "@infra-plane/ui/lib/format";
import { useOutletContext } from "react-router";
import { DeployHint } from "~/components/deploy/deploy-hint";
import { ReconcileSwitch } from "~/components/drift/reconcile-switch";
import { StackUpdatesSection } from "~/components/image-updates/stack-updates-section";
import { Pill } from "~/components/pill";
import { WorkloadActions } from "~/components/workload-actions";
import { uptimeSec, workloadHealthPill, workloadStatePill } from "~/lib/runtime";
import type { StackLayoutData } from "~/lib/stack-layout";

// The stack's Overview tab: its workloads, then the volumes and networks the host declares.
export function meta() {
  return [{ title: "Stack overview - infra-plane" }];
}

export default function StackOverview() {
  const {
    host,
    detail,
    deploys,
    reconcile = null,
    updates = null,
  } = useOutletContext<StackLayoutData>();
  const names = new Map(detail.workloads.map((w) => [w.id, w.name]));
  const nameOf = (id: string) => names.get(id) ?? id;
  // A single-workload stack's actions sit in the page header only (spec 044, US3; D40), so the
  // row carries no actions cell.
  const single = detail.workloads.length === 1;
  return (
    <div className="space-y-6">
      {detail.reachable ? null : (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          Host {host.name} is unreachable. Showing the last read
          {detail.readAt ? `, ${formatTime(detail.readAt)}` : ": none yet"}
          {detail.error ? ` (${detail.error})` : ""}. Changes are disabled until it responds.
        </p>
      )}

      {deploys && deploys.runner === null ? <DeployHint /> : null}

      <ReconcileSwitch
        key={`${host.name}/${detail.name}`}
        host={host.name}
        stack={detail.name}
        initial={reconcile}
      />

      {updates ? <StackUpdatesSection updates={updates} /> : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Workloads</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {detail.workloads.length === 0 ? (
            <p className="text-sm text-muted-foreground">No workloads in this stack.</p>
          ) : (
            <Table aria-label="Workloads">
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Image</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Health</TableHead>
                  <TableHead>Uptime</TableHead>
                  <TableHead>Restarts</TableHead>
                  {single ? null : <TableHead />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {detail.workloads.map((w) => {
                  const health = workloadHealthPill(w.health);
                  const up = uptimeSec(w);
                  return (
                    <TableRow key={w.id}>
                      <TableCell className="mono font-medium">{w.name}</TableCell>
                      <TableCell className="mono">{w.image?.ref ?? "-"}</TableCell>
                      <TableCell>
                        <Pill spec={workloadStatePill(w.state)} />
                      </TableCell>
                      <TableCell>{health ? <Pill spec={health} /> : "-"}</TableCell>
                      <TableCell>{up === null ? "-" : formatDuration(up)}</TableCell>
                      <TableCell>{w.restartCount ?? "-"}</TableCell>
                      {single ? null : (
                        <TableCell className="text-right">
                          <WorkloadActions host={host} workload={w} />
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {detail.volumes ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Volumes</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {detail.volumes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No volumes.</p>
            ) : (
              <Table aria-label="Volumes">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Driver</TableHead>
                    <TableHead>Mounted by</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.volumes.map((v) => (
                    <TableRow key={v.name}>
                      <TableCell className="mono font-medium">{v.name}</TableCell>
                      <TableCell>{v.driver ?? "-"}</TableCell>
                      <TableCell>
                        {v.mounts.length === 0
                          ? "-"
                          : v.mounts.map((m) => (
                              <div key={`${m.workloadId}:${m.path}`}>
                                <span className="mono">{nameOf(m.workloadId)}</span> at{" "}
                                <span className="mono">{m.path}</span>
                              </div>
                            ))}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}

      {detail.networks ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Networks</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {detail.networks.length === 0 ? (
              <p className="text-sm text-muted-foreground">No networks.</p>
            ) : (
              <Table aria-label="Networks">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Driver</TableHead>
                    <TableHead>Joined by</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.networks.map((n) => (
                    <TableRow key={n.name}>
                      <TableCell className="mono font-medium">{n.name}</TableCell>
                      <TableCell>{n.driver ?? "-"}</TableCell>
                      <TableCell className="mono">
                        {n.workloadIds.length === 0 ? "-" : n.workloadIds.map(nameOf).join(", ")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
