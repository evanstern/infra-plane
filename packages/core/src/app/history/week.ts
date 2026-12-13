// Hour-of-week helpers for the learned detector (spec 130 R4). The week starts on Monday 00:00 in
// the configured IANA time zone, so a Tuesday 21:00 baseline means 21:00 on the wall clock there
// across a clock change. Pure and deterministic: nothing reads the machine's own zone.
import { HOUR_MS } from "../../ports/metrics-history.js";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const formatters = new Map<string, Intl.DateTimeFormat>();

const formatterOf = (timeZone: string): Intl.DateTimeFormat => {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, f);
  }
  return f;
};

/** 0 to 167: hours since Monday 00:00 on the wall clock of `timeZone`. */
export const weekHourOf = (at: Date, timeZone: string): number => {
  const parts = formatterOf(timeZone).formatToParts(at);
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const hh = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const day = Math.max(0, WEEKDAYS.indexOf(wd as (typeof WEEKDAYS)[number]));
  return day * 24 + hh;
};

/** `Tue 21:00`, from a week hour. */
export const weekHourLabel = (weekHour: number): string =>
  `${WEEKDAYS[Math.floor(weekHour / 24) % 7]} ${String(weekHour % 24).padStart(2, "0")}:00`;

/** `Tue 21:00-23:00`: the span of `count` hours from a week hour. */
export const weekSpanLabel = (weekHour: number, count: number): string => {
  const end = (weekHour + count) % 168;
  return `${weekHourLabel(weekHour)}-${String(end % 24).padStart(2, "0")}:00`;
};

export const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1
    ? (s[mid] as number)
    : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
};

/** One hour of a series keyed by its start in epoch milliseconds. */
export type HourValues = ReadonlyMap<number, number>;

/**
 * The baseline for the hour starting at `hour`: the median of the same week hour over up to
 * `weeks` past weeks. A week back is found by its wall-clock week hour, within an hour of exactly
 * 7 days earlier (so a clock change moves the match by an hour, not a week). Null when no past
 * week has a reading.
 */
export const baselineAt = (
  values: HourValues,
  hour: Date,
  weeks: number,
  timeZone: string,
): number | null => {
  const want = weekHourOf(hour, timeZone);
  const found: number[] = [];
  for (let k = 1; k <= weeks; k++) {
    const exact = hour.getTime() - k * 7 * 24 * HOUR_MS;
    for (const t of [exact, exact - HOUR_MS, exact + HOUR_MS]) {
      const v = values.get(t);
      if (v !== undefined && weekHourOf(new Date(t), timeZone) === want) {
        found.push(v);
        break;
      }
    }
  }
  return median(found);
};
