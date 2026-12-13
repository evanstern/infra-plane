import { ChartBlock } from "@infra-plane/ui/components/ds/chart-block";
import { Button } from "@infra-plane/ui/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@infra-plane/ui/components/ui/card";
import { useCallback, useEffect, useState } from "react";
import { formatTime } from "~/lib/api";
import {
  type MetricTimeframe,
  metricCharts,
  type SeriesPoints,
  TIMEFRAMES,
} from "~/lib/vm-resources";

/** A metric series read: what the VM and the node routes both answer (spec 062, spec 106). */
export type SeriesRead =
  | {
      supported: true;
      timeframe: MetricTimeframe;
      points: SeriesPoints["points"];
      readAt: string;
    }
  | { supported: false; reason: string };

/** CPU, memory and network (and disk, for a VM) over an hour, a day or a week. */
export function UseOverTime({
  initial,
  read,
  disk = true,
}: {
  initial: SeriesRead | null;
  read: (timeframe: MetricTimeframe) => Promise<SeriesRead>;
  /** False for a node: it has no disk throughput. */
  disk?: boolean;
}) {
  const [timeframe, setTimeframe] = useState<MetricTimeframe>("day");
  const [series, setSeries] = useState<SeriesRead | null>(initial);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (next: MetricTimeframe) => {
      setTimeframe(next);
      setError(null);
      try {
        setSeries(await read(next));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Unexpected error");
      }
    },
    [read],
  );
  useEffect(() => setSeries(initial), [initial]);

  const unsupported = series && !series.supported ? series.reason : null;
  const metrics = series?.supported === true ? series : null;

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
              {metricCharts(metrics, { disk }).map((c) => (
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
              {formatTime(metrics.readAt)}.
            </p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
