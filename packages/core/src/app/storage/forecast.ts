// The capacity forecast (spec 060, research R5): a least-squares line of used bytes on time over
// the last `windowDays`. It needs a minimum span and sample count before it says anything about
// the future; a share already at or past `fullPct` is full whatever its history, because that is a
// fact and not a forecast. Pure: the caller hands in the samples and the clock.
import type { Forecast } from "@infra-plane/contracts";

export interface ForecastOptions {
  readonly windowDays: number;
  readonly horizonDays: number;
  /** Days between the first and last sample in the window before a line is fitted. */
  readonly minDays: number;
  /** Samples in the window before a line is fitted. */
  readonly minSamples: number;
  /** Percent used at which the state is `full`. */
  readonly fullPct: number;
}

/** The latest instant a Date can hold. */
const MAX_DATE_MS = 8.64e15;

export const DEFAULT_FORECAST: ForecastOptions = {
  windowDays: 30,
  horizonDays: 90,
  minDays: 7,
  minSamples: 24,
  fullPct: 95,
};

export interface SamplePoint {
  readonly at: Date;
  readonly usedBytes: number;
  readonly totalBytes: number;
}

const DAY_MS = 86_400_000;

/** Percent of `total` that `used` is; null when the total is not a positive number. */
export const usedPctOf = (used: number, total: number): number | null =>
  total > 0 ? (used / total) * 100 : null;

/** The forecast of one subject from its samples (any order) as of `now`. */
export const forecastOf = (
  subject: string,
  samples: readonly SamplePoint[],
  now: Date,
  options: ForecastOptions = DEFAULT_FORECAST,
): Forecast => {
  const nowMs = now.getTime();
  const from = nowMs - options.windowDays * DAY_MS;
  const inWindow = samples
    .filter((s) => s.at.getTime() <= nowMs && s.at.getTime() >= from)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const base = {
    subject,
    method: "linear" as const,
    windowDays: options.windowDays,
    horizonDays: options.horizonDays,
  };
  const first = inWindow[0];
  const last = inWindow[inWindow.length - 1];
  if (!first || !last) {
    return {
      ...base,
      samples: 0,
      spanDays: 0,
      slopeBytesPerDay: null,
      fillDate: null,
      usedPct: null,
      state: "unknown",
    };
  }
  const spanDays = (last.at.getTime() - first.at.getTime()) / DAY_MS;
  const usedPct = usedPctOf(last.usedBytes, last.totalBytes);
  const common = { ...base, samples: inWindow.length, spanDays, usedPct };
  const full = usedPct !== null && usedPct >= options.fullPct;
  if (inWindow.length < options.minSamples || spanDays < options.minDays) {
    return {
      ...common,
      slopeBytesPerDay: null,
      fillDate: null,
      state: full ? "full" : "unknown",
    };
  }

  // Least squares of used bytes on days since the first sample.
  const xs = inWindow.map((s) => (s.at.getTime() - first.at.getTime()) / DAY_MS);
  const ys = inWindow.map((s) => s.usedBytes);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = (xs[i] as number) - mx;
    sxx += dx * dx;
    sxy += dx * ((ys[i] as number) - my);
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  if (slope <= 0) {
    return { ...common, slopeBytesPerDay: slope, fillDate: null, state: full ? "full" : "ok" };
  }
  const intercept = my - slope * mx;
  const reaches = (last.totalBytes - intercept) / slope; // days since the first sample
  const fillMs = Math.max(first.at.getTime() + reaches * DAY_MS, last.at.getTime());
  // A near-flat slope puts the crossing past the last representable date: no fill date then.
  if (!Number.isFinite(fillMs) || fillMs > MAX_DATE_MS) {
    return { ...common, slopeBytesPerDay: slope, fillDate: null, state: full ? "full" : "ok" };
  }
  const fillDate = new Date(fillMs);
  const filling = fillMs <= nowMs + options.horizonDays * DAY_MS;
  return {
    ...common,
    slopeBytesPerDay: slope,
    fillDate: fillDate.toISOString(),
    state: full ? "full" : filling ? "filling" : "ok",
  };
};
