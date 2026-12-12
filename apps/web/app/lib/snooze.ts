// Snooze end times (spec 098): the quick choices and the picker both produce one ISO time with an
// offset. "Next week" is the next Monday at 09:00 in the deployment time zone (IP_TIMEZONE), so the
// helpers here convert between a wall time in a zone and an instant. Pure; the clock is a parameter.

const HOUR_MS = 3_600_000;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export interface Wall {
  readonly year: number;
  readonly month: number; // 1 to 12
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

/** Whether the name is an IANA zone this runtime knows. */
export function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The zone to use: the deployment's when it is a valid name, else UTC. */
export const safeZone = (zone: string | null | undefined): string =>
  zone && isTimeZone(zone) ? zone : "UTC";

/** The wall clock in `zone` at the instant `ms`. */
export function wallOf(ms: number, zone: string): Wall {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(new Date(ms));
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return {
    year: n("year"),
    month: n("month"),
    day: n("day"),
    hour: n("hour"),
    minute: n("minute"),
  };
}

const asUtc = (w: Wall): number => Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);

/** The instant at which the wall clock in `zone` reads `wall`. A time skipped by a clock change moves forward. */
export function instantOf(wall: Wall, zone: string): number {
  const target = asUtc(wall);
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const offset = asUtc(wallOf(guess, zone)) - guess;
    const next = target - offset;
    if (next === guess) break;
    guess = next;
  }
  return guess;
}

export interface QuickChoice {
  readonly id: "1h" | "12h" | "24h" | "next-week";
  readonly label: string;
  /** ISO time with an offset. */
  readonly until: string;
}

/** Next Monday at 09:00 in `zone`; when today is Monday it is the Monday a week away. */
export function nextWeek(nowMs: number, zone: string): number {
  const today = wallOf(nowMs, zone);
  const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
  const ahead = weekday === 1 ? 7 : (8 - weekday) % 7;
  const monday = new Date(Date.UTC(today.year, today.month - 1, today.day + ahead));
  return instantOf(
    {
      year: monday.getUTCFullYear(),
      month: monday.getUTCMonth() + 1,
      day: monday.getUTCDate(),
      hour: 9,
      minute: 0,
    },
    zone,
  );
}

/** The quick choices at the clock `nowMs`: 1 hour, 12 hours, 24 hours, next week. */
export function quickChoices(nowMs: number, zone: string): readonly QuickChoice[] {
  const iso = (ms: number) => new Date(ms).toISOString();
  return [
    { id: "1h", label: "1 hour", until: iso(nowMs + HOUR_MS) },
    { id: "12h", label: "12 hours", until: iso(nowMs + 12 * HOUR_MS) },
    { id: "24h", label: "24 hours", until: iso(nowMs + 24 * HOUR_MS) },
    { id: "next-week", label: "Next week", until: iso(nextWeek(nowMs, zone)) },
  ];
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "Until Mon 15 Dec, 09:00": the end time as a wall time in `zone`. */
export function untilText(iso: string, zone: string): string {
  const ms = new Date(iso).getTime();
  const w = wallOf(ms, zone);
  const weekday = WEEKDAYS[new Date(Date.UTC(w.year, w.month - 1, w.day)).getUTCDay()];
  const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(w.year, w.month - 1, 1)),
  );
  return `Until ${weekday} ${w.day} ${month}, ${pad(w.hour)}:${pad(w.minute)}`;
}

/** The ISO end time for a day picked in the calendar (its local date parts) and an "HH:MM" time. */
export function pickedUntil(day: Date, time: string, zone: string): string | null {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m) return null;
  const ms = instantOf(
    {
      year: day.getFullYear(),
      month: day.getMonth() + 1,
      day: day.getDate(),
      hour: Number(m[1]),
      minute: Number(m[2]),
    },
    zone,
  );
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** Today in `zone` as a local-midnight Date, for the calendar's earliest day. */
export function todayIn(nowMs: number, zone: string): Date {
  const w = wallOf(nowMs, zone);
  return new Date(w.year, w.month - 1, w.day);
}
