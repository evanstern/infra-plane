import type { ChartPayload } from "@infra-plane/contracts";
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import { cn } from "../../lib/utils";
import { type ChartConfig, ChartContainer } from "../ui/chart";
import { TableBlock } from "./display-blocks";
import { formatBytes } from "./size-trend";

/** The first series is a solid line, the second always has a different dash, so hue is never the
 * only difference (additions §3.1). */
export const CHART_SERIES = [
  { color: "var(--chart-1)", dash: undefined },
  { color: "var(--chart-2)", dash: "6 4" },
] as const;

export const CHART_THRESHOLD_STROKE = "var(--chart-threshold)";

const fmtValue = (v: number, unit: string): string =>
  unit === "bytes" ? formatBytes(v) : unit ? `${v} ${unit}` : String(v);

/** Tick labels: the day (MM-DD) by default, or the time of day (HH:MM, UTC) for series that span hours. */
export type ChartAxis = "date" | "time";

export const chartTickLabel = (t: string, axis: ChartAxis): string => {
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return t;
  return axis === "time" ? d.toISOString().slice(11, 16) : d.toISOString().slice(5, 10);
};

/**
 * Up to two series and one threshold (spec 041). Each line is labelled at its end, there is no
 * legend, the newest value is printed as text, and the data is a table behind a disclosure. No
 * ok, danger or warn hue is used: crossing a threshold is a sentence, not a colour.
 */
export function ChartBlock({
  payload,
  axis = "date",
}: {
  payload: ChartPayload;
  /** `time` for a series within a day or two (VM metrics); the default labels days. */
  axis?: ChartAxis;
}) {
  const series = payload.series;
  const times = [...new Set(series.flatMap((s) => s.points.map((p) => p.t)))].sort(
    (a, b) => Date.parse(a) - Date.parse(b),
  );
  const data = times.map((t) => {
    const row: Record<string, string | number> = { t };
    series.forEach((s, i) => {
      const p = s.points.find((q) => q.t === t);
      if (p) row[`s${i}`] = p.v;
    });
    return row;
  });
  const config: ChartConfig = Object.fromEntries(
    series.map((s, i) => [`s${i}`, { label: s.label, color: CHART_SERIES[i]?.color }]),
  );
  const first = series[0];
  const last = first?.points[first.points.length - 1];
  const lastText = last ? fmtValue(last.v, payload.unit) : payload.lastValueText;
  return (
    <div data-slot="chart-block" className="grid min-w-0 gap-2 px-2.5 py-2">
      <p data-slot="chart-last" className="m-0 text-sm">
        <span className="text-fg-muted">Latest</span>{" "}
        <span className="mono text-md font-semibold">{lastText}</span>
        {first ? <span className="text-fg-muted">{` (${first.label})`}</span> : null}
        {payload.threshold ? (
          <span className="text-fg-muted">
            {`, ${payload.threshold.label} ${fmtValue(payload.threshold.value, payload.unit)}`}
          </span>
        ) : null}
      </p>
      {series.length > 0 ? (
        <ChartContainer config={config} className="aspect-[2/1] max-h-48">
          <LineChart data={data} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="t"
              tickFormatter={(t: string) => chartTickLabel(t, axis)}
              tick={{ fill: "var(--fg-muted)", fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: "var(--border-strong)" }}
              minTickGap={24}
            />
            <YAxis
              width={56}
              tickCount={3}
              tickFormatter={(v: number) => fmtValue(v, payload.unit)}
              tick={{ fill: "var(--fg-muted)", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
            />
            {payload.threshold ? (
              <ReferenceLine
                y={payload.threshold.value}
                ifOverflow="extendDomain"
                stroke={CHART_THRESHOLD_STROKE}
                strokeDasharray="2 3"
                label={{
                  value: payload.threshold.label,
                  position: "insideTopRight",
                  fill: "var(--fg)",
                  fontSize: 11,
                }}
              />
            ) : null}
            {series.map((s, i) => {
              const style = CHART_SERIES[i] ?? CHART_SERIES[0];
              const lastIndex = data.length - 1;
              return (
                <Line
                  key={s.label}
                  dataKey={`s${i}`}
                  type="monotone"
                  stroke={style.color}
                  strokeWidth={2}
                  strokeDasharray={style.dash}
                  dot={false}
                  isAnimationActive={false}
                  connectNulls
                  label={({
                    x,
                    y,
                    index,
                  }: {
                    x?: number | string;
                    y?: number | string;
                    index?: number;
                  }) =>
                    index === lastIndex && x !== undefined && y !== undefined ? (
                      <text
                        key="end"
                        x={x}
                        y={Number(y) - 8}
                        textAnchor="end"
                        fontSize={11}
                        fill="var(--fg)"
                      >
                        {s.label}
                      </text>
                    ) : (
                      <g key={`g${index}`} />
                    )
                  }
                />
              );
            })}
          </LineChart>
        </ChartContainer>
      ) : (
        <p className="m-0 text-sm text-fg-muted">No data.</p>
      )}
      <details data-slot="chart-data" className={cn("text-sm")}>
        <summary className="cursor-pointer text-fg-accent">Data table</summary>
        <div className="mt-1 overflow-x-auto rounded-md border border-border">
          <TableBlock payload={payload.table} />
        </div>
      </details>
    </div>
  );
}
