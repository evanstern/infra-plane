// The chart of a storage forecast (spec 060): the samples as a solid series, the forecast as a
// second dashed series to the fill date (or the horizon), and the total as the threshold. Pure, so
// the server (the `storage.will-fill` Inbox body) and the Share page draw the same chart.
import type { ChartPayload } from "./display.js";
import type { ForecastDetail } from "./storage.js";

const GB = 1_000_000_000;
const DAY_MS = 86_400_000;
/** Points of the used series in the body; the table behind the chart has one row per point. */
const MAX_POINTS = 120;

/** `1500 GB`, `2 TB`: decimal units, at most one decimal. */
export const storageBytesText = (bytes: number): string => {
  const trim = (n: number): string => String(Math.round(n * 10) / 10);
  if (bytes >= 1000 * GB) return `${trim(bytes / (1000 * GB))} TB`;
  return `${trim(bytes / GB)} GB`;
};

const gb = (bytes: number): number => Math.round((bytes / GB) * 100) / 100;

/** Every n-th point, keeping the newest, so the chart holds at most `MAX_POINTS`. */
const thin = <T>(points: readonly T[]): T[] => {
  if (points.length <= MAX_POINTS) return [...points];
  const step = Math.ceil(points.length / MAX_POINTS);
  const out = points.filter((_, i) => (points.length - 1 - i) % step === 0);
  return out;
};

export const storageChart = (f: ForecastDetail): ChartPayload | null => {
  const last = f.points[f.points.length - 1];
  if (!last) return null;
  const used = thin(f.points).map((p) => ({ t: p.at, v: gb(p.usedBytes) }));
  const series: ChartPayload["series"] = [{ label: "Used", points: used }];
  if (f.fillDate !== null && f.slopeBytesPerDay !== null && f.slopeBytesPerDay > 0) {
    const lastMs = Date.parse(last.at);
    const horizonEnd = lastMs + f.horizonDays * DAY_MS;
    const fillMs = Date.parse(f.fillDate);
    const reachesTotal = fillMs <= horizonEnd;
    const endMs = reachesTotal ? fillMs : horizonEnd;
    const endBytes = reachesTotal
      ? last.totalBytes
      : Math.min(last.totalBytes, last.usedBytes + f.slopeBytesPerDay * f.horizonDays);
    series.push({
      label: "Forecast",
      points: [
        { t: last.at, v: gb(last.usedBytes) },
        { t: new Date(endMs).toISOString(), v: gb(endBytes) },
      ],
    });
  }
  const pct = Math.round((last.usedBytes / last.totalBytes) * 100);
  return {
    series,
    threshold: { label: "Total", value: gb(last.totalBytes) },
    unit: "GB",
    lastValueText: `${storageBytesText(last.usedBytes)} of ${storageBytesText(last.totalBytes)} used (${pct}%)`,
    table: {
      columns: [
        { key: "at", label: "Read", type: "time" },
        { key: "usedGb", label: "Used (GB)", type: "number" },
        { key: "totalGb", label: "Total (GB)", type: "number" },
      ],
      rows: thin(f.points).map((p) => ({
        at: p.at,
        usedGb: gb(p.usedBytes),
        totalGb: gb(p.totalBytes),
      })),
    },
  };
};
