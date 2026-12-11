// Small formatters shared by the design-system components and the screens.
import { createContext, useContext } from "react";

/** Pins the locale and time zone, so a server render and a browser render format alike. */
export interface TimeFormat {
  locale: string;
  timeZone: string;
}

/** Local time in the browser's locale, unless a `TimeFormat` pins it (the gallery does). */
export function formatTime(value: string | null | undefined, format?: TimeFormat): string {
  if (!value) return "-";
  const date = new Date(value);
  return format
    ? date.toLocaleString(format.locale, { timeZone: format.timeZone })
    : date.toLocaleString();
}

/** Fixed-width clock time, `HH:mm:ss` (24-hour), for columns that must line up. */
export function formatClock(value: string, format?: TimeFormat): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    ...(format ? { timeZone: format.timeZone } : {}),
  }).format(date);
  return parts;
}

/**
 * `YYYY-MM-DD HH:mm` in the viewer's local time (or the pinned `TimeFormat` zone), always the same
 * width so a column of times aligns. "-" for a missing or unparseable value.
 */
export function formatTimeFixed(value: string | null | undefined, format?: TimeFormat): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  const parts = new Intl.DateTimeFormat("en-US", {
    ...(format ? { timeZone: format.timeZone } : {}),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

export const planPath = (id: string): string => `/plans/${encodeURIComponent(id)}`;

/**
 * Screens that render on the server (the gallery) wrap their content in this provider with a
 * fixed locale and time zone. Without it, a UTC server and a local browser format a time
 * differently, and React reports a hydration mismatch. Client-only screens need no provider.
 */
export const TimeFormatContext = createContext<TimeFormat | undefined>(undefined);
export const useTimeFormat = () => useContext(TimeFormatContext);

function duration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/** "5m ago" for an ISO time, relative to `nowMs`. */
export function formatAgo(iso: string, nowMs: number): string {
  const seconds = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 1000));
  return `${duration(seconds)} ago`;
}

export { duration as formatDuration };
