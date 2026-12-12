import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { UseOverTime } from "~/components/use-over-time";
import { formatTime } from "~/lib/api";
import {
  formatBytes,
  formatUptime,
  getNodeMetrics,
  type NodeResourcesData,
} from "~/lib/node-resources";
import { formatMemory } from "~/lib/vm-resources";

/** The node's allocation and its use over time (spec 106); no right-sizing hints. */
export function NodeResources({ node, data }: { node: string; data: NodeResourcesData }) {
  const resources = data.resources?.supported === true ? data.resources : null;
  const facts: [string, string][] = resources
    ? [
        [
          "Cores",
          `${resources.cores} (${resources.sockets} ${resources.sockets === 1 ? "socket" : "sockets"})`,
        ],
        ["Memory", formatMemory(resources.memoryMiB)],
        [
          "Root disk",
          `${formatBytes(resources.diskUsedBytes)} used of ${formatBytes(resources.diskTotalBytes)}`,
        ],
        ["Uptime", formatUptime(resources.uptimeSec)],
      ]
    : [];
  return (
    <div className="space-y-6">
      {data.error ? (
        <p role="alert" className="text-sm text-destructive">
          Could not read the node's resources. {data.error}
        </p>
      ) : null}
      {data.resources && !data.resources.supported ? (
        <p className="text-sm text-muted-foreground">
          Allocation is not available from this hypervisor.
        </p>
      ) : null}
      {resources ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Allocation</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm">
              {facts.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-muted-foreground">Read {formatTime(resources.readAt)}.</p>
          </CardContent>
        </Card>
      ) : null}
      <UseOverTime initial={data.metrics} read={(tf) => getNodeMetrics(node, tf)} disk={false} />
    </div>
  );
}
