// Settings, "Storage" (spec 060, FR-009): each storage instance with its adapter, last report and
// whether it answered, and each mount probe with the mounts it covers. Nothing is shown without
// storage: the section is absent, as the routes are.
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@infra-plane/ui/components/ui/table";
import { formatAgo, formatTime } from "@infra-plane/ui/lib/format";
import { useCallback, useEffect, useState } from "react";
import { AddShareForm, RescanButton, ShareEntriesTable } from "~/components/storage/share-parts";
import {
  getInstanceShares,
  getStorageInstances,
  getStorageProbes,
  type InstanceShares,
  type MountProbeStatusView,
  type StorageInstanceView,
} from "~/lib/api";
import { lastScannedText } from "~/lib/storage";
import { useNowMs } from "~/lib/use-now";

interface Loaded {
  instances: StorageInstanceView[];
  probes: MountProbeStatusView[];
  shares: InstanceShares[];
}

function lastRead(at: string | null, nowMs: number): string {
  if (at === null) return "never";
  return nowMs > 0 ? `${formatTime(at)} (${formatAgo(at, nowMs)})` : formatTime(at);
}

const yesNo = (ok: boolean, error: string | null): string =>
  ok ? "yes" : `no${error ? ` (${error})` : ""}`;

export function StorageSettings() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const nowMs = useNowMs();
  const [reload, setReload] = useState(0);
  const changed = useCallback(() => setReload((n) => n + 1), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reload` is the refresh trigger
  useEffect(() => {
    let cancelled = false;
    Promise.all([getStorageInstances(), getStorageProbes()])
      .then(async ([instances, probes]) => {
        const shares = await Promise.all(instances.map((i) => getInstanceShares(i.name)));
        return { instances, probes, shares: shares.flatMap((x) => (x ? [x] : [])) };
      })
      .then(
        (l) => {
          if (!cancelled) setLoaded(l);
        },
        () => {
          if (!cancelled) setFailed(true);
        },
      );
    return () => {
      cancelled = true;
    };
  }, [reload]);

  if (failed) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Storage</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p role="alert" className="text-sm text-destructive">
            The storage instances could not be read.
          </p>
        </CardContent>
      </Card>
    );
  }
  if (loaded === null || (loaded.instances.length === 0 && loaded.probes.length === 0)) return null;

  return (
    <Card data-slot="storage-settings">
      <CardHeader>
        <CardTitle>
          <h2>Storage</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <section className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-medium">Instances</h3>
            <RescanButton instance={null} onDone={changed} />
          </div>
          <div className="relative overflow-x-auto">
            <Table aria-label="Storage instances">
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Adapter</TableHead>
                  <TableHead>Last report</TableHead>
                  <TableHead>Reachable</TableHead>
                  <TableHead>Scan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loaded.instances.map((i) => (
                  <TableRow key={i.name}>
                    <TableCell className="mono font-medium">{i.name}</TableCell>
                    <TableCell>{i.kind}</TableCell>
                    <TableCell>{lastRead(i.lastReadAt, nowMs)}</TableCell>
                    <TableCell>{yesNo(i.reachable, i.error)}</TableCell>
                    <TableCell>
                      <span className="mr-2 text-xs text-muted-foreground">
                        {lastScannedText(i.lastScanAt, nowMs)}
                      </span>
                      <RescanButton instance={i.name} onDone={changed} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
        <section className="space-y-3" data-slot="declared-shares">
          <h3 className="text-sm font-medium">Declared shares</h3>
          <p className="text-sm text-muted-foreground">
            A share you expect on an instance. One the read account cannot see is shown as not
            visible, with the reason.
          </p>
          {loaded.shares.map((g) => {
            const declared = g.entries.filter((e) => e.declared !== null);
            return declared.length === 0 ? null : (
              <div key={g.instance.name} className="space-y-1">
                <p className="mono text-sm">{g.instance.name}</p>
                <ShareEntriesTable
                  instance={g.instance.name}
                  entries={declared}
                  onChanged={changed}
                />
              </div>
            );
          })}
          <AddShareForm
            instances={loaded.instances.map((i) => i.name)}
            instance={null}
            onAdded={changed}
          />
        </section>
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Mount probes</h3>
          {loaded.probes.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No mount probe is configured, so client mounts are not checked.
            </p>
          ) : (
            <div className="relative overflow-x-auto">
              <Table aria-label="Mount probes">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Adapter</TableHead>
                    <TableHead>Mounts</TableHead>
                    <TableHead>Remount</TableHead>
                    <TableHead>Last read</TableHead>
                    <TableHead>Reachable</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loaded.probes.map((p) => (
                    <TableRow key={p.name}>
                      <TableCell className="mono font-medium">{p.name}</TableCell>
                      <TableCell>{p.kind}</TableCell>
                      <TableCell>{p.mounts}</TableCell>
                      <TableCell>{p.remount ? "can remount" : "read only"}</TableCell>
                      <TableCell>{lastRead(p.lastReadAt, nowMs)}</TableCell>
                      <TableCell>{yesNo(p.reachable, p.error)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
