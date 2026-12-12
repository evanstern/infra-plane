import type { MetricSeriesRead } from "@infra-plane/contracts";
import { ChartBlock } from "@infra-plane/ui/components/ds/chart-block";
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
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useCsrf } from "~/components/vm-actions";
import { createPlan, formatTime, planPath } from "~/lib/api";
import {
  formatMemory,
  getVmMetrics,
  type Hints,
  isSupported,
  type MetricSeries,
  type MetricTimeframe,
  metricCharts,
  proposedDiskSize,
  type VmResources as Resources,
  severityWord,
  TIMEFRAMES,
  type Transcodes,
  transcodeHardwareText,
  type VmResourcesData,
} from "~/lib/vm-resources";

interface VmLike {
  vmid: number;
  name: string;
  status: string;
  lock: string | null;
}

const when = (iso: string): string => formatTime(iso);

/** The VM's allocation, use over time, right-sizing hints, passthrough devices and transcodes. */
export function VmResources({
  vm,
  stale,
  data,
}: {
  vm: VmLike;
  stale: boolean;
  data: VmResourcesData;
}) {
  const csrf = useCsrf();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [growing, setGrowing] = useState<{ disk: string; size: number } | null>(null);

  const resources = isSupported(data.resources) ? data.resources : null;
  const hints = isSupported(data.hints) ? data.hints : null;
  const transcodes = isSupported(data.transcodes) ? data.transcodes : null;
  const canGrow = data.canGrow && !stale && !vm.lock;

  async function grow(disk: string, newSizeGiB: number) {
    setBusy(true);
    setError(null);
    try {
      const created = await createPlan("vm.disk.grow", vm.vmid, { disk, newSizeGiB }, csrf);
      await navigate(planPath(created.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unexpected error");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {data.error ? (
        <p role="alert" className="text-sm text-destructive">
          Could not read the VM's resources. {data.error}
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

      {data.resources && !data.resources.supported ? (
        <p className="text-sm text-muted-foreground">
          Allocation is not available from this hypervisor.
        </p>
      ) : null}
      {resources ? (
        <Allocation
          resources={resources}
          vmName={vm.name}
          canGrow={canGrow}
          busy={busy}
          growing={growing}
          setGrowing={setGrowing}
          onGrow={(disk, size) => void grow(disk, size)}
        />
      ) : null}

      <UseOverTime vmid={vm.vmid} initial={data.metrics} />

      {data.hints && !data.hints.supported ? null : hints ? (
        <HintsCard
          hints={hints}
          canGrow={canGrow}
          busy={busy}
          firstDisk={resources?.disks[0]?.id ?? null}
          onGrow={(disk, size) => void grow(disk, size)}
        />
      ) : null}

      {resources && resources.devices.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Passed-through devices</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {resources.devices.map((d) => (
                <li key={d.id} className="flex flex-wrap items-baseline gap-2">
                  <span className="mono">{d.id}</span>
                  <span>{d.name}</span>
                  <span className="text-muted-foreground">
                    {d.kind === "gpu" ? "GPU, passed through" : `${d.kind}, passed through`}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {transcodes ? <TranscodesCard transcodes={transcodes} /> : null}
    </div>
  );
}

function Allocation({
  resources,
  vmName,
  canGrow,
  busy,
  growing,
  setGrowing,
  onGrow,
}: {
  resources: Resources;
  vmName: string;
  canGrow: boolean;
  busy: boolean;
  growing: { disk: string; size: number } | null;
  setGrowing: (g: { disk: string; size: number } | null) => void;
  onGrow: (disk: string, size: number) => void;
}) {
  const vcpus = resources.cores * resources.sockets;
  const facts: [string, string][] = [
    [
      "vCPUs",
      `${vcpus} (${resources.sockets} ${resources.sockets === 1 ? "socket" : "sockets"} of ${resources.cores})`,
    ],
    ["Memory", formatMemory(resources.memoryMiB)],
    [
      "Balloon minimum",
      resources.balloonMiB === null ? "not configured" : formatMemory(resources.balloonMiB),
    ],
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Allocation</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Disk</TableHead>
              <TableHead>Bus</TableHead>
              <TableHead>Storage</TableHead>
              <TableHead>Size</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {resources.disks.map((d) => (
              <TableRow key={d.id}>
                <TableCell className="mono">{d.id}</TableCell>
                <TableCell>{d.bus}</TableCell>
                <TableCell>{d.storage ?? "-"}</TableCell>
                <TableCell>{d.sizeGiB} GiB</TableCell>
                <TableCell className="text-right">
                  {canGrow ? (
                    growing?.disk === d.id ? (
                      <form
                        className="flex flex-wrap items-end justify-end gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          onGrow(d.id, growing.size);
                        }}
                      >
                        <div className="space-y-1 text-left">
                          <Label htmlFor={`grow-${d.id}`}>New size of {d.id}, in GiB</Label>
                          <Input
                            id={`grow-${d.id}`}
                            type="number"
                            inputMode="numeric"
                            min={d.sizeGiB + 1}
                            step={1}
                            required
                            className="w-28"
                            value={growing.size}
                            onChange={(e) =>
                              setGrowing({ disk: d.id, size: Number(e.target.value) })
                            }
                          />
                        </div>
                        <Button type="submit" size="sm" disabled={busy}>
                          Make a plan
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setGrowing(null)}
                        >
                          Cancel
                        </Button>
                      </form>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        aria-label={`Grow disk ${d.id} of ${vmName}`}
                        onClick={() => setGrowing({ disk: d.id, size: d.sizeGiB + 8 })}
                      >
                        Grow disk
                      </Button>
                    )
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground">
          A disk can only be grown. The guest's filesystem is not grown; do that inside the VM. Read{" "}
          {when(resources.readAt)}.
        </p>
      </CardContent>
    </Card>
  );
}

function UseOverTime({ vmid, initial }: { vmid: number; initial: MetricSeriesRead | null }) {
  const [timeframe, setTimeframe] = useState<MetricTimeframe>("day");
  const [series, setSeries] = useState<MetricSeriesRead | null>(initial);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (next: MetricTimeframe) => {
      setTimeframe(next);
      setError(null);
      try {
        setSeries(await getVmMetrics(vmid, next));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Unexpected error");
      }
    },
    [vmid],
  );
  useEffect(() => setSeries(initial), [initial]);

  const unsupported = series && !series.supported ? series.reason : null;
  const metrics: MetricSeries | null = series?.supported === true ? series : null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-3">
          <h2>Use over time</h2>
          {unsupported === null ? (
            <fieldset className="flex gap-1">
              <legend className="sr-only">Timeframe</legend>
              {TIMEFRAMES.map((t) => (
                <Button
                  key={t.id}
                  type="button"
                  size="sm"
                  variant={timeframe === t.id ? "default" : "outline"}
                  aria-pressed={timeframe === t.id}
                  onClick={() => void load(t.id)}
                >
                  {t.label}
                </Button>
              ))}
            </fieldset>
          ) : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {unsupported !== null ? (
          <p className="text-sm text-muted-foreground">
            History is not available from this hypervisor. {unsupported}.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            Could not read the history. {error}
          </p>
        ) : null}
        {metrics ? (
          <>
            <div className="grid gap-4 min-[900px]:grid-cols-2">
              {metricCharts(metrics).map((c) => (
                <section key={c.id} aria-labelledby={`chart-${c.id}`} className="min-w-0">
                  <h3 id={`chart-${c.id}`} className="text-sm font-medium">
                    {c.title}
                  </h3>
                  <ChartBlock payload={c.payload} axis={timeframe === "week" ? "date" : "time"} />
                </section>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {TIMEFRAMES.find((t) => t.id === metrics.timeframe)?.label}, times in UTC. Read{" "}
              {when(metrics.readAt)}.
            </p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

function HintsCard({
  hints,
  canGrow,
  busy,
  firstDisk,
  onGrow,
}: {
  hints: Hints;
  canGrow: boolean;
  busy: boolean;
  firstDisk: string | null;
  onGrow: (disk: string, size: number) => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Right-sizing hints</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {hints.hints.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No hints. They need at least 3 days of history, and use that falls outside the
            thresholds. Read {when(hints.readAt)}.
          </p>
        ) : (
          <ul className="space-y-3">
            {hints.hints.map((h) => {
              const size = proposedDiskSize(h);
              return (
                <li key={`${h.kind}`} className="space-y-1 text-sm">
                  <p>
                    <span className="mr-2 font-medium">{severityWord(h.severity)}.</span>
                    {h.sentence}
                  </p>
                  <p className="text-xs text-muted-foreground">Evidence: {h.evidence}</p>
                  {size !== null && canGrow && firstDisk ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => onGrow(firstDisk, size)}
                    >
                      Grow disk to {size} GiB
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {hints.hints.length > 0 ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Hints are advice only; nothing changes until you make a plan. Read {when(hints.readAt)}.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function TranscodesCard({ transcodes }: { transcodes: Transcodes }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Transcodes</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {transcodes.servers.some((s) => !s.reachable) ? (
          <p role="alert" className="text-sm text-destructive">
            Could not read{" "}
            {transcodes.servers
              .filter((s) => !s.reachable)
              .map((s) => s.name)
              .join(", ")}
            ; its transcodes are missing from this list.
          </p>
        ) : null}
        {transcodes.transcodes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No transcodes right now on {transcodes.servers.map((s) => s.name).join(", ")}.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Server</TableHead>
                <TableHead>Client</TableHead>
                <TableHead>Item</TableHead>
                <TableHead>Codec</TableHead>
                <TableHead>Encoder</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transcodes.transcodes.map((t) => (
                <TableRow key={`${t.server}|${t.client}|${t.item ?? ""}`}>
                  <TableCell>{t.server}</TableCell>
                  <TableCell>{t.client}</TableCell>
                  <TableCell>{t.item ?? "-"}</TableCell>
                  <TableCell>{t.codec ?? "-"}</TableCell>
                  <TableCell>{transcodeHardwareText(t.hardware)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <p className="text-xs text-muted-foreground">Read {when(transcodes.readAt)}.</p>
      </CardContent>
    </Card>
  );
}
