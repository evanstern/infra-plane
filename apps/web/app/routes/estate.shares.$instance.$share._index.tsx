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
import { formatTime } from "@infra-plane/ui/lib/format";
import { Link, useOutletContext } from "react-router";
import { CapacityChart } from "~/components/storage/capacity-chart";
import { MountActions } from "~/components/storage/mount-actions";
import type { ShareLayoutData } from "~/lib/share-layout";
import { bytesText, mountPill, percentText } from "~/lib/storage";

// The share's Overview tab: where it lives, how full it is, who mounts it and the capacity chart.
export function meta() {
  return [{ title: "Share overview - infra-plane" }];
}

export default function ShareOverview() {
  const { detail, remountAvailable } = useOutletContext<ShareLayoutData>();
  const { share, forecast } = detail;
  const total = share.quotaBytes ?? forecast.points[forecast.points.length - 1]?.totalBytes ?? null;
  const facts: [string, string][] = [
    ["Instance", share.instance],
    ["Volume", share.volume ? `${share.volume.name} (${share.volume.status})` : "not reported"],
    ["Protocols", share.protocols.length > 0 ? share.protocols.join(", ") : "-"],
    ["Used", `${bytesText(share.usedBytes)} (${percentText(share.usedBytes, total)})`],
    [
      "Quota",
      share.quotaBytes === null ? "none; the volume's size applies" : bytesText(share.quotaBytes),
    ],
    ["Read", formatTime(share.at)],
  ];
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Share</h2>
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

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Capacity</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <CapacityChart forecast={forecast} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Client mounts</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {share.mounts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No client mount of this share is declared, so nothing reports on how it is mounted.
            </p>
          ) : (
            <Table aria-label="Client mounts">
              <TableHeader>
                <TableRow>
                  <TableHead>Host</TableHead>
                  <TableHead>Mount point</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Checked</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {share.mounts.map((m) => (
                  <TableRow key={`${m.host}:${m.mountPoint}`}>
                    <TableCell className="mono">
                      {m.vm !== null ? (
                        <Link
                          to={`/estate/vms/${m.vm}`}
                          className="underline-offset-2 hover:underline"
                        >
                          {m.host}
                        </Link>
                      ) : (
                        m.host
                      )}
                    </TableCell>
                    <TableCell className="mono">{m.mountPoint}</TableCell>
                    <TableCell>{m.mode}</TableCell>
                    <TableCell>
                      {(() => {
                        const pill = mountPill(m.state);
                        return (
                          <StatusBadge
                            family={pill.family}
                            state={pill.state}
                            detail={pill.detail}
                          />
                        );
                      })()}
                      {m.latencyMs !== null ? (
                        <span className="ml-2 text-xs text-muted-foreground">
                          {Math.round(m.latencyMs)} ms
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {formatTime(m.at)}
                    </TableCell>
                    <TableCell>
                      <MountActions
                        mount={m}
                        share={`${share.instance}/${share.name}`}
                        remountAvailable={remountAvailable}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
