import type { RuntimeHostState, StackDetail } from "@infra-plane/contracts";
import { DisclosureLine } from "~/components/disclosure-line";
import { Pill } from "~/components/pill";
import { WorkloadActions } from "~/components/workload-actions";
import { workloadHealthPill, workloadStatePill } from "~/lib/runtime";
import { containerRow } from "~/lib/stack-overview";

/**
 * The stack's containers (spec 161): one line each (name, state, health, uptime) that opens in place
 * to its image, restarts, storage and its Restart and Stop buttons. The only kind of row on the
 * page that opens to act on something; each button still makes a plan at the gate.
 */
export function StackContainers({
  host,
  detail,
}: {
  host: Pick<RuntimeHostState, "capabilities" | "reachable">;
  detail: StackDetail;
}) {
  if (detail.workloads.length === 0) {
    return <p className="text-sm text-muted-foreground">No containers in this stack.</p>;
  }
  return (
    <ul aria-label="Containers" className="m-0 grid list-none gap-2 p-0">
      {detail.workloads.map((w) => {
        const row = containerRow(w);
        const health = workloadHealthPill(w.health);
        const storage = (detail.volumes ?? []).flatMap((v) =>
          v.mounts
            .filter((m) => m.workloadId === w.id)
            .map((m) => ({ name: v.name, path: m.path })),
        );
        return (
          <li key={w.id}>
            <DisclosureLine
              slot="container"
              summary={
                <>
                  <span className="mono font-medium">{row.name}</span>
                  <Pill spec={workloadStatePill(w.state)} />
                  {health ? <Pill spec={health} /> : null}
                  <span className="text-xs text-muted-foreground">
                    {row.uptime === null ? "not running" : `up ${row.uptime}`}
                  </span>
                </>
              }
            >
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
                <dt className="text-muted-foreground">Image</dt>
                <dd className="mono [overflow-wrap:anywhere]">{w.image?.ref ?? "-"}</dd>
                <dt className="text-muted-foreground">Restarts</dt>
                <dd>{row.restarts === null ? "-" : `${row.restarts} since it started`}</dd>
                <dt className="text-muted-foreground">Storage</dt>
                <dd>
                  {storage.length === 0
                    ? detail.volumes
                      ? "none mounted"
                      : "-"
                    : storage.map((s) => (
                        <div key={`${s.name}:${s.path}`}>
                          <span className="mono">{s.name}</span> at{" "}
                          <span className="mono">{s.path}</span>
                        </div>
                      ))}
                </dd>
              </dl>
              <WorkloadActions host={host} workload={w} />
            </DisclosureLine>
          </li>
        );
      })}
    </ul>
  );
}
