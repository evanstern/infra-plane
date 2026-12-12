// Helpers for the Schedules section (spec 047 D10): the add and edit form's values and checks,
// the words for a run's duration and lateness, and the mapping of the API's `field: message`
// bad-input text onto form fields. No React here, so the tests can call it directly.
import {
  SCHEDULE_INTERVAL_UNITS,
  SCHEDULE_MIN_INTERVAL_MINUTES,
  SCHEDULE_TITLE_MAX,
  SCHEDULE_WEEKDAYS,
  type ScheduleCreateRequest,
} from "@infra-plane/contracts";
import { formatDuration } from "@infra-plane/ui/lib/format";
import type { Schedule } from "./api";

export type CadenceKind = "every" | "daily" | "weekly";
type Unit = (typeof SCHEDULE_INTERVAL_UNITS)[number];
type Day = (typeof SCHEDULE_WEEKDAYS)[number];

export const UNIT_LABELS: Record<Unit, string> = {
  minutes: "minutes",
  hours: "hours",
  days: "days",
};

export const DAY_LABELS: Record<Day, string> = {
  sun: "Sunday",
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
};

export { SCHEDULE_INTERVAL_UNITS, SCHEDULE_WEEKDAYS };

/** What the form holds: strings, as the inputs do. */
export interface ScheduleFormValues {
  title: string;
  jobKind: string;
  cadenceKind: CadenceKind;
  n: string;
  unit: Unit;
  day: Day;
  at: string;
}

export type FieldName = "title" | "jobKind" | "n" | "at" | "day";
export type FieldErrors = Partial<Record<FieldName | "form", string>>;

export const emptyForm = (jobKind: string): ScheduleFormValues => ({
  title: "",
  jobKind,
  cadenceKind: "every",
  n: "15",
  unit: "minutes",
  day: "mon",
  at: "06:00",
});

export function formFromSchedule(s: Schedule): ScheduleFormValues {
  const base: ScheduleFormValues = { ...emptyForm(s.jobKind), title: s.title };
  const c = s.cadence;
  if (c.kind === "every") return { ...base, cadenceKind: "every", n: String(c.n), unit: c.unit };
  if (c.kind === "daily") return { ...base, cadenceKind: "daily", at: c.at };
  return { ...base, cadenceKind: "weekly", day: c.day, at: c.at };
}

const UNIT_MINUTES: Record<Unit, number> = { minutes: 1, hours: 60, days: 1440 };

/** Checks the form the way the API will, so most mistakes show before a request is made. */
export function validateForm(
  v: ScheduleFormValues,
): { ok: true; body: ScheduleCreateRequest } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const title = v.title.trim();
  if (title === "") errors.title = "Give the schedule a title.";
  else if (title.length > SCHEDULE_TITLE_MAX) {
    errors.title = `Use at most ${SCHEDULE_TITLE_MAX} characters.`;
  }
  if (v.jobKind === "") errors.jobKind = "Choose what the schedule runs.";

  let cadence: ScheduleCreateRequest["cadence"] | null = null;
  if (v.cadenceKind === "every") {
    const n = Number(v.n);
    if (v.n.trim() === "" || !Number.isInteger(n) || n < 1) {
      errors.n = "Enter a whole number, 1 or more.";
    } else if (n * UNIT_MINUTES[v.unit] < SCHEDULE_MIN_INTERVAL_MINUTES) {
      errors.n = `An interval must be at least ${SCHEDULE_MIN_INTERVAL_MINUTES} minutes.`;
    } else cadence = { kind: "every", n, unit: v.unit };
  } else {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.at)) errors.at = "Enter a time of day, like 06:30.";
    else if (v.cadenceKind === "daily") cadence = { kind: "daily", at: v.at };
    else cadence = { kind: "weekly", day: v.day, at: v.at };
  }

  if (Object.keys(errors).length > 0 || cadence === null) return { ok: false, errors };
  return { ok: true, body: { title, jobKind: v.jobKind, cadence } };
}

/**
 * Maps a bad-input message of the form `title: give the schedule a title` (or
 * `cadence.n: an interval must be at least 5 minutes`) onto a form field. A message that names no
 * known field goes to `form`.
 */
export function fieldErrorsFromApi(detail: string | null, fallback: string): FieldErrors {
  const m = detail ? /^([A-Za-z.]+): (.+)$/.exec(detail) : null;
  const text = (m?.[2] ?? detail ?? fallback).replace(/^./, (c) => c.toUpperCase());
  const field = m?.[1] ?? "";
  if (field === "title") return { title: text };
  if (field === "jobKind") return { jobKind: text };
  if (field === "cadence.n" || field === "cadence.unit") return { n: text };
  if (field === "cadence.at") return { at: text };
  if (field === "cadence.day") return { day: text };
  return { form: detail ?? fallback };
}

/** "420 ms", "3s", "1m". "-" when the run has not both started and finished. */
export function runDurationText(startedAt: string | null, finishedAt: string | null): string {
  if (!startedAt || !finishedAt) return "-";
  const ms = Math.max(0, Date.parse(finishedAt) - Date.parse(startedAt));
  if (ms < 1000) return `${ms} ms`;
  return formatDuration(Math.round(ms / 1000));
}

/** "on time" under a second, else "3s late". "-" for a run that did not start. */
export function lateText(lateBy: number | null): string {
  if (lateBy === null) return "-";
  if (lateBy < 1000) return "on time";
  return `${formatDuration(Math.round(lateBy / 1000))} late`;
}

export const scheduleDomId = (id: string): string => `schedule-${id}`;
