// Cadence math for schedules (spec 047 D3): every N minutes, hours or days, or daily and weekly
// at a time of day. Times of day are read in an IANA time zone through Intl; no dependency.
import { z } from "zod";

export const MIN_INTERVAL_MINUTES = 5;

export const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const WEEKDAY_NAMES: Record<Weekday, string> = {
  sun: "Sunday",
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
};

const UNIT_MINUTES = { minutes: 1, hours: 60, days: 1440 } as const;
export type IntervalUnit = keyof typeof UNIT_MINUTES;

const timeOfDay = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "a time of day as HH:MM, 00:00 to 23:59");

export const cadenceSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("every"),
      n: z.number().int().min(1).max(10_000),
      unit: z.enum(["minutes", "hours", "days"]),
    })
    .refine((c) => c.n * UNIT_MINUTES[c.unit] >= MIN_INTERVAL_MINUTES, {
      message: `an interval must be at least ${MIN_INTERVAL_MINUTES} minutes`,
      path: ["n"],
    }),
  z.object({ kind: z.literal("daily"), at: timeOfDay }),
  z.object({ kind: z.literal("weekly"), day: z.enum(WEEKDAYS), at: timeOfDay }),
]);

export type Cadence = z.infer<typeof cadenceSchema>;

export const isValidTimeZone = (tz: string): boolean => {
  if (tz === "") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const formatters = new Map<string, Intl.DateTimeFormat>();
const formatterFor = (tz: string): Intl.DateTimeFormat => {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(tz, f);
  }
  return f;
};

interface Wall {
  readonly y: number;
  readonly mo: number; // 1-12
  readonly d: number;
  readonly h: number;
  readonly mi: number;
  readonly s: number;
}

const wallOf = (ms: number, tz: string): Wall => {
  const p: Record<string, number> = {};
  for (const part of formatterFor(tz).formatToParts(new Date(ms))) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  return {
    y: p.year ?? 0,
    mo: p.month ?? 1,
    d: p.day ?? 1,
    h: p.hour ?? 0,
    mi: p.minute ?? 0,
    s: p.second ?? 0,
  };
};

/** Offset of the zone from UTC at an instant, in ms (east is positive). */
const offsetAt = (ms: number, tz: string): number => {
  const w = wallOf(ms, tz);
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000;
};

/**
 * The instant at which the zone's wall clock reads the given date and time. A time inside a
 * skipped hour moves forward; a time that happens twice resolves to its first occurrence.
 */
const wallToInstant = (y: number, mo: number, d: number, h: number, mi: number, tz: string) => {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const day = 86_400_000;
  const offsets = new Set([offsetAt(guess - day, tz), offsetAt(guess + day, tz)]);
  const candidates = [...offsets].map((o) => guess - o);
  const consistent = candidates.filter((t) => offsetAt(t, tz) === guess - t);
  if (consistent.length > 0) return Math.min(...consistent);
  return Math.max(...candidates);
};

const parseTime = (at: string): { h: number; mi: number } => {
  const [h, mi] = at.split(":");
  return { h: Number(h), mi: Number(mi) };
};

/** The first run strictly after `after`. */
export const nextRunAt = (cadence: Cadence, after: Date, timeZone: string): Date => {
  if (cadence.kind === "every") {
    return new Date(after.getTime() + cadence.n * UNIT_MINUTES[cadence.unit] * 60_000);
  }
  const { h, mi } = parseTime(cadence.at);
  const today = wallOf(after.getTime(), timeZone);
  for (let offset = 0; offset <= 8; offset++) {
    const date = new Date(Date.UTC(today.y, today.mo - 1, today.d + offset));
    if (cadence.kind === "weekly" && WEEKDAYS[date.getUTCDay()] !== cadence.day) continue;
    const t = wallToInstant(
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
      h,
      mi,
      timeZone,
    );
    if (t > after.getTime()) return new Date(t);
  }
  throw new Error("no next run found within eight days");
};

export const describeCadence = (cadence: Cadence): string => {
  switch (cadence.kind) {
    case "every": {
      const singular = cadence.unit.slice(0, -1);
      if (cadence.n === 1) return singular === "hour" ? "Every hour" : `Every ${singular}`;
      return `Every ${cadence.n} ${cadence.unit}`;
    }
    case "daily":
      return `Daily at ${cadence.at}`;
    case "weekly":
      return `Weekly on ${WEEKDAY_NAMES[cadence.day]} at ${cadence.at}`;
  }
};

/**
 * The instant `days` calendar days from `at`, at the same wall-clock time in the zone (a day that
 * has 23 or 25 hours at a DST change still counts as one). Negative `days` go back.
 */
export const addLocalDays = (at: Date, days: number, timeZone: string): Date => {
  const w = wallOf(at.getTime(), timeZone);
  const base = wallToInstant(w.y, w.mo, w.d + days, w.h, w.mi, timeZone);
  return new Date(base + w.s * 1000 + (at.getTime() % 1000));
};
