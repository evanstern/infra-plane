// Small formatters shared by the design-system components and the screens.
import { createContext, useContext } from "react";
import type { TimeFormat } from "~/lib/api";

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
