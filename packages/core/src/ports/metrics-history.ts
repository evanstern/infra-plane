// Metrics-history port (ADR-0121, spec 130): hourly history of one subject's signal, in neutral
// nouns, for the learned detector. One object per configured instance; the kind says where the
// history lives (`hypervisor`, `beszel`, `rollup`, `fake`, later a time-series database).
// Read-only. Adapters throw only PortError with codes Unreachable | Forbidden | Invalid |
// NotFound | Unsupported, and never put a credential in a message.

/**
 * What a series measures: `cpu` is the mean CPU percent (0 to 100) over the hour; `events:<kind>`
 * is the number of Timeline events of that kind in the hour.
 */
export type HistorySignal = "cpu" | `events:${string}`;

export const isEventsSignal = (s: HistorySignal): s is `events:${string}` =>
  s.startsWith("events:");

/** One hour of history. `hour` is the start of the hour (UTC, on the hour); null: no reading. */
export interface HistoryPoint {
  readonly hour: Date;
  readonly value: number | null;
}

export interface MetricsHistoryPort {
  /** The instance name from configuration. */
  readonly name: string;
  /** "hypervisor" | "beszel" | "rollup" | "fake" | later others. */
  readonly kind: string;
  /**
   * Whether this instance can serve a series for the subject (`vm:<id>`, `node:<name>`,
   * `host:<name>`, `container:<host>/<name>`, `workload:<host>/<id>` or a Timeline entity key).
   * Decided from the key and the instance's configuration only; it reads nothing.
   */
  covers(subjectKey: string, signal: HistorySignal): boolean;
  /**
   * The hourly points from `from` up to (not including) `to`, oldest first, one per hour the
   * source has a reading for. An hour without a reading is absent or has a null value. A
   * `deadline` already past throws Unreachable. A subject the source does not know throws
   * NotFound; a subject it does not cover throws Unsupported.
   */
  series(
    subjectKey: string,
    signal: HistorySignal,
    from: Date,
    to: Date,
    deadline: Date,
  ): Promise<HistoryPoint[]>;
}

export const HOUR_MS = 3_600_000;

/** The start of the UTC hour that contains `t`. */
export const hourStart = (t: Date): Date => new Date(Math.floor(t.getTime() / HOUR_MS) * HOUR_MS);

/**
 * Averages timestamped readings into hours: each hour with at least one non-null reading gets the
 * mean, rounded to two decimals; readings outside `from` to `to` are dropped. Shared by the
 * adapters that read finer points than an hour.
 */
export const averageToHours = (
  readings: readonly { readonly at: Date; readonly value: number | null }[],
  from: Date,
  to: Date,
): HistoryPoint[] => {
  const sums = new Map<number, { sum: number; n: number }>();
  for (const r of readings) {
    if (r.value === null || !Number.isFinite(r.value)) continue;
    const t = r.at.getTime();
    if (t < from.getTime() || t >= to.getTime()) continue;
    const h = Math.floor(t / HOUR_MS) * HOUR_MS;
    const cur = sums.get(h) ?? { sum: 0, n: 0 };
    cur.sum += r.value;
    cur.n += 1;
    sums.set(h, cur);
  }
  return [...sums.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([h, v]) => ({ hour: new Date(h), value: Math.round((v.sum / v.n) * 100) / 100 }));
};
