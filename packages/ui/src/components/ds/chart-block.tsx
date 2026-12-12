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

const fmtTick = (t: string | number): string => {
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? String(t) : d.toISOString().slice(5, 10);
};

type Series = ChartPayload["series"];

const DAY_MS = 86_400_000;

/** Tick label by span: HH:mm (UTC) up to two days, MM-DD beyond. */
export const fmtSpanTick = (t: string | number, spanMs: number): string => {
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return String(t);
  const iso = d.toISOString();
  return spanMs <= 2 * DAY_MS ? iso.slice(11, 16) : iso.slice(5, 10);
};

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * Rows for the plot, one per distinct timestamp, oldest first. When every `t` parses as a date the
 * rows carry the epoch in `x` and the plot uses a time scale, so equal time is equal width (a
 * forecast of 40 days beside 30 days of samples takes 4/7 of the width, not one tick). Otherwise
 * `x` is the label and the axis is categorical, as before.
 */
export function chartRows(series: Series): {
  rows: Record<string, string | number>[];
  timeScale: boolean;
} {
  const times = [...new Set(series.flatMap((s) => s.points.map((p) => p.t)))];
  const timeScale = times.length > 0 && times.every((t) => !Number.isNaN(Date.parse(t)));
  if (timeScale) times.sort((a, b) => Date.parse(a) - Date.parse(b));
  const rows = times.map((t) => {
    const row: Record<string, string | number> = { t, x: timeScale ? Date.parse(t) : t };
    series.forEach((s, i) => {
      const p = s.points.find((q) => q.t === t);
      if (p) row[`s${i}`] = p.v;
    });
    return row;
  });
  return { rows, timeScale };
}

/** One legend entry: a short swatch in the series' stroke and dash, then its label. */
function LegendItem({ index, label }: { index: number; label: string }) {
  const style = CHART_SERIES[index] ?? CHART_SERIES[0];
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width="20" height="8" aria-hidden="true">
        <line
          x1="0"
          y1="4"
          x2="20"
          y2="4"
          stroke={style.color}
          strokeWidth={2}
          strokeDasharray={style.dash}
        />
      </svg>
      <span>{label}</span>
    </span>
  );
}

/**
 * Up to two series and one threshold (spec 041). A legend row above the plot names each line by
 * its stroke and dash, the points sit on a time scale when the timestamps parse, the newest value
 * is printed as text, and the data is a table behind a disclosure. No ok, danger or warn hue is
 * used: crossing a threshold is a sentence, not a colour.
 */
export function ChartBlock({
  payload,
  variant = "default",
  axis = "date",
}: {
  payload: ChartPayload;
  /** `time` labels the x ticks with the time of day (UTC), for a series within a day or two
   * (VM metrics); the default labels days. */
  axis?: "date" | "time";
  /** `counts`: whole-number counts per bucket (step line, integer y ticks, span-aware x ticks,
   * "n lines in the latest bucket"). The default is the look every other chart has. */
  variant?: "default" | "counts";
}) {
  const counts = variant === "counts";
  const series = payload.series;
  const { rows: data, timeScale } = chartRows(series);
  const config: ChartConfig = Object.fromEntries(
    series.map((s, i) => [`s${i}`, { label: s.label, color: CHART_SERIES[i]?.color }]),
  );
  const first = series[0];
  const last = first?.points[first.points.length - 1];
  const xs = data.map((row) => Date.parse(String(row.t))).filter((n) => !Number.isNaN(n));
  const spanMs = xs.length > 1 ? Math.max(...xs) - Math.min(...xs) : 0;
  const lastText = last ? fmtValue(last.v, payload.unit) : payload.lastValueText;
  return (
    <div data-slot="chart-block" className="grid min-w-0 gap-2 px-2.5 py-2">
      <p data-slot="chart-last" className="m-0 text-sm">
        {counts ? (
          last ? (
            <>
              <span className="mono text-md font-semibold">
                {plural(last.v, payload.unit.replace(/s$/, ""), payload.unit)}
              </span>{" "}
              <span className="text-fg-muted">in the latest bucket</span>
            </>
          ) : (
            <span className="text-fg-muted">{payload.lastValueText}</span>
          )
        ) : (
          <>
            <span className="text-fg-muted">Latest</span>{" "}
            <span className="mono text-md font-semibold">{lastText}</span>
            {first ? <span className="text-fg-muted">{` (${first.label})`}</span> : null}
          </>
        )}
        {payload.threshold ? (
          <span className="text-fg-muted">
            {`, ${payload.threshold.label} ${fmtValue(payload.threshold.value, payload.unit)}`}
          </span>
        ) : null}
      </p>
      {series.length > 0 ? (
        <div
          data-slot="chart-legend"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg"
        >
          {series.map((s, i) => (
            <LegendItem key={s.label} index={i} label={s.label} />
          ))}
        </div>
      ) : null}
      {series.length > 0 ? (
        <ChartContainer config={config} className="aspect-[2/1] max-h-48">
          <LineChart data={data} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="x"
              {...(timeScale
                ? {
                    type: "number" as const,
                    scale: "time" as const,
                    domain: ["dataMin", "dataMax"],
                  }
                : {})}
              tickFormatter={
                axis === "time"
                  ? (t: string | number) => fmtSpanTick(t, 0)
                  : counts
                    ? (t: string | number) => fmtSpanTick(t, spanMs)
                    : fmtTick
              }
              tick={{ fill: "var(--fg-muted)", fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: "var(--border-strong)" }}
              minTickGap={24}
            />
            <YAxis
              width={56}
              tickCount={3}
              {...(counts ? { allowDecimals: false, domain: [0, "auto"] as [number, string] } : {})}
              tickFormatter={(v: number) => (counts ? String(v) : fmtValue(v, payload.unit))}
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
              return (
                <Line
                  key={s.label}
                  dataKey={`s${i}`}
                  type={counts ? "stepAfter" : "monotone"}
                  stroke={style.color}
                  strokeWidth={2}
                  strokeDasharray={style.dash}
                  dot={false}
                  isAnimationActive={false}
                  connectNulls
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
