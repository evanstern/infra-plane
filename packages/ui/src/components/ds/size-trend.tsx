import { cn } from "../../lib/utils";

const W = 64;
const H = 18;
const PAD = 2;

/** "1.5 GiB" style size, shared by the trend caption and the backup tables. */
export function formatBytes(bytes: number | null): string {
  if (bytes === null) return "-";
  const GiB = 1024 ** 3;
  if (bytes >= GiB) return `${(bytes / GiB).toFixed(1)} GiB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MiB`;
  return `${Math.round(bytes / 1024)} KiB`;
}

/**
 * A small line of recent backup sizes, oldest first. The text beside the line states the newest
 * size and the direction, so the chart is never the only carrier of the information.
 */
export function SizeTrend({ sizes, className }: { sizes: readonly number[]; className?: string }) {
  if (sizes.length === 0) return <span className="text-fg-muted">-</span>;
  const newest = sizes[sizes.length - 1] as number;
  const previous = sizes.length > 1 ? (sizes[sizes.length - 2] as number) : null;
  const max = Math.max(...sizes);
  const min = Math.min(...sizes);
  const span = max - min || 1;
  const x = (i: number) =>
    sizes.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (sizes.length - 1);
  const y = (v: number) => H - PAD - ((v - min) * (H - 2 * PAD)) / span;
  const points = sizes.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const direction =
    previous === null || newest === previous ? "steady" : newest > previous ? "up" : "down";
  return (
    <span data-slot="size-trend" className={cn("inline-flex items-center gap-2", className)}>
      <svg
        role="img"
        aria-label={`Size of the last ${sizes.length} backups, ${direction}`}
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        className="text-fg-muted"
      >
        <polyline
          points={points}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={x(sizes.length - 1)} cy={y(newest)} r={2} fill="currentColor" />
      </svg>
      <span className="mono text-sm">{formatBytes(newest)}</span>
    </span>
  );
}
