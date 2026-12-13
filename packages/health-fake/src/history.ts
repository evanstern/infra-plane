// The `fake` metrics-history instance (ADR-0121, spec 130 R2): a deterministic weekly-shaped CPU
// series per subject, generated from the injected clock, for the demo and the end-to-end walk.
// The history starts `startDays` before the clock's first reading, so a demo has more than the
// 14 days a learned detector needs. A control call makes one subject drop: its last hours read as
// a few percent of usual until it is restored.
import {
  type HistoryPoint,
  type HistorySignal,
  HOUR_MS,
  hourStart,
  type MetricsHistoryPort,
  PortError,
} from "@infra-plane/core";

export interface FakeMetricsHistory extends MetricsHistoryPort {
  /** The subjects it serves. */
  readonly subjects: readonly string[];
  /** From now on, the last hours of the subject read as a drop (about 3% of usual). */
  drop(subject: string): void;
  /** The subject reads as usual again. */
  restore(subject: string): void;
  dropped(): readonly string[];
}

export interface FakeMetricsHistoryOptions {
  readonly name: string;
  readonly clock: () => Date;
  /** Subject keys served, for example `vm:9002`. */
  readonly subjects: readonly string[];
  /** Days of history before the first reading. Default 21. */
  readonly startDays?: number;
}

/** The usual CPU percent of an hour: a daily curve, busier on weekday evenings, never near zero. */
export const fakeUsualCpu = (hour: Date, seed: number): number => {
  const h = hour.getUTCHours();
  const dow = hour.getUTCDay(); // 0 Sunday
  const daily = Math.max(0, Math.sin(((h - 6) / 24) * 2 * Math.PI));
  const weekday = dow >= 1 && dow <= 5 ? 1 : 0.6;
  const v = 6 + seed + 34 * daily * weekday;
  return Math.round(v * 10) / 10;
};

/** How many of the last hours a dropped subject covers. */
const DROP_HOURS = 3;

export const createFakeMetricsHistory = (opts: FakeMetricsHistoryOptions): FakeMetricsHistory => {
  const startsAt = hourStart(
    new Date(opts.clock().getTime() - (opts.startDays ?? 21) * 24 * HOUR_MS),
  ).getTime();
  const down = new Set<string>();
  const seedOf = (subject: string): number =>
    [...subject].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 7, 0);
  const covers = (key: string, signal: HistorySignal): boolean =>
    signal === "cpu" && opts.subjects.includes(key);

  return {
    name: opts.name,
    kind: "fake",
    subjects: [...opts.subjects],
    covers,
    drop: (s) => void down.add(s),
    restore: (s) => void down.delete(s),
    dropped: () => [...down],

    async series(key, signal, from, to, deadline) {
      if (!covers(key, signal)) {
        throw new PortError("Unsupported", `${opts.name} does not serve ${signal} for ${key}`);
      }
      const now = opts.clock();
      if (deadline.getTime() <= now.getTime()) {
        throw new PortError("Unreachable", `${opts.name} read past its deadline`);
      }
      const lastFull = hourStart(now).getTime();
      const points: HistoryPoint[] = [];
      const dropFrom = lastFull - DROP_HOURS * HOUR_MS;
      for (
        let t = Math.max(hourStart(from).getTime(), startsAt);
        t < to.getTime() && t < lastFull;
        t += HOUR_MS
      ) {
        if (t < from.getTime()) continue;
        const usual = fakeUsualCpu(new Date(t), seedOf(key));
        const value = down.has(key) && t >= dropFrom ? Math.round(usual * 3) / 100 : usual;
        points.push({ hour: new Date(t), value });
      }
      return points;
    },
  };
};
