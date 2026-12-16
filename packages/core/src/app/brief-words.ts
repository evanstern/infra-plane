// Words for a plan's brief (spec 140): time, size and duration the way a person says them. Pure
// and deterministic: the zone is passed in (IP_TIMEZONE), nothing reads the machine's own.
import type { PlanBrief, PlanBriefFact } from "@infra-plane/contracts";

const formatters = new Map<string, Intl.DateTimeFormat>();

const formatterOf = (timeZone: string): Intl.DateTimeFormat => {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(timeZone, f);
  }
  return f;
};

/** "Tue 15 Dec, 02:00" on the wall clock of `timeZone`. */
export const wordsTime = (at: Date, timeZone = "UTC"): string => {
  const p = Object.fromEntries(
    formatterOf(timeZone)
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute}`;
};

/** "18.4 GB", "512.0 MB", "3.0 KB" or "12 B": decimal units, one decimal. */
export const wordsSize = (bytes: number): string => {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  if (bytes >= 1e3) return `${(bytes / 1e3).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
};

/** "11 min", "about 12 min" with `about`, "45 s", "1 h 5 min". Rounds to whole minutes from 90 s. */
export const wordsDuration = (ms: number, opts: { about?: boolean } = {}): string => {
  const sec = Math.max(0, Math.round(ms / 1000));
  const lead = opts.about ? "about " : "";
  if (sec < 90) return `${lead}${sec} s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${lead}${min} min`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest === 0 ? `${lead}${h} h` : `${lead}${h} h ${rest} min`;
};

/** A backup by its time and size: "Tue 15 Dec, 02:00 · 18.4 GB". The size is left out when unknown. */
export const wordsBackup = (
  at: Date,
  sizeBytes: number | null | undefined,
  timeZone = "UTC",
): string =>
  typeof sizeBytes === "number" && sizeBytes > 0
    ? `${wordsTime(at, timeZone)} · ${wordsSize(sizeBytes)}`
    : wordsTime(at, timeZone);

/** Builds a brief; the fact list must hold 3 to 6 entries (the contract checks the same). */
export const brief = (
  title: string,
  sentence: string,
  facts: readonly PlanBriefFact[],
): PlanBrief => ({ title, sentence, facts: [...facts] });
