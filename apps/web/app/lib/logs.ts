// Helpers of the Logs report and the store-backed Logs tabs (spec 061). Pure.
import type {
  ChartPayload,
  LogCounts,
  LogQueryInput,
  LogWindow,
  PatternView,
  StoreLogLineView,
} from "@infra-plane/contracts";
import { logReportPath } from "@infra-plane/contracts";
import type { LogLine } from "@infra-plane/ui/components/ds/log-stream";

export const WINDOW_LABELS: Record<LogWindow, string> = {
  "15m": "Last 15 minutes",
  "1h": "Last hour",
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
};

const WINDOW_SEC: Record<LogWindow, number> = {
  "15m": 900,
  "1h": 3600,
  "24h": 86_400,
  "7d": 604_800,
};

/** The UI asks for this many lines; the API allows more (research R7). */
export const UI_LINES = 500;

/** Bucket width for the count chart: about 48 buckets over the window, on a round step. */
export function stepFor(input: {
  window?: LogWindow | undefined;
  from?: string | undefined;
  to?: string | undefined;
}): number {
  const spanSec =
    input.from !== undefined
      ? Math.max(
          60,
          ((input.to ? Date.parse(input.to) : Date.now()) - Date.parse(input.from)) / 1000,
        )
      : WINDOW_SEC[input.window ?? "1h"];
  const target = spanSec / 48;
  return [60, 300, 900, 3600, 21_600, 86_400].find((s) => s >= target) ?? 86_400;
}

/** The window's length in days, for the retention note. */
export function windowDays(input: {
  window?: LogWindow | undefined;
  from?: string | undefined;
  to?: string | undefined;
}): number {
  if (input.from !== undefined) {
    const to = input.to ? Date.parse(input.to) : Date.now();
    return (to - Date.parse(input.from)) / 86_400_000;
  }
  return WINDOW_SEC[input.window ?? "1h"] / 86_400;
}

/** One stored line for the LogStream: time, level and entity first, then the text. */
export function toLogLine(l: StoreLogLineView): LogLine {
  const who =
    l.entity ??
    `unplaced ${Object.entries(l.labels)
      .map(([k, v]) => `${k}=${v}`)
      .join(" ")}`.trim();
  const level = l.level ? l.level.toUpperCase().padEnd(5, " ") : "     ";
  return { at: l.at, text: `${level} [${who}] ${l.text}` };
}

/** Pages arrive newest first; the stream ends on the newest line, so show oldest first. */
export const toLogLines = (lines: readonly StoreLogLineView[]): LogLine[] =>
  [...lines].reverse().map(toLogLine);

/** The count chart's payload (the same shape the assistant's chart block takes). */
export function countChart(counts: LogCounts): ChartPayload {
  const points = counts.buckets.map((b) => ({ t: b.at, v: b.count }));
  const last = points[points.length - 1];
  return {
    series: [{ label: "Lines", points }],
    threshold: null,
    unit: "lines",
    lastValueText: last ? `${last.v} ${last.v === 1 ? "line" : "lines"}` : "no lines",
    table: {
      columns: [
        { key: "t", label: "Time", type: "time" },
        { key: "v", label: "Lines", type: "number" },
      ],
      rows: points.map((p) => ({ t: p.t, v: p.v })),
    },
  };
}

/** Comma-separated field text to a list; blanks dropped. */
export const splitList = (text: string): string[] =>
  text
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");

/** A query with its empty lists removed, as the API and the address take it. */
export function cleanQuery(q: LogQueryInput): LogQueryInput {
  return {
    ...(q.entities && q.entities.length > 0 ? { entities: q.entities } : {}),
    ...(q.terms && q.terms.length > 0 ? { terms: q.terms } : {}),
    ...(q.exclude && q.exclude.length > 0 ? { exclude: q.exclude } : {}),
    ...(q.level ? { level: q.level } : {}),
    ...(q.from ? { from: q.from } : {}),
    ...(q.to ? { to: q.to } : {}),
    ...(!q.from && !q.to && q.window ? { window: q.window } : {}),
  };
}

/** The report's link that queries a pattern: its first literal words as the term, over 24 h. */
export function patternQueryHref(p: PatternView): string {
  const chunks = p.template
    .split(/<[a-z]+>/)
    .map((c) => c.trim())
    .filter((c) => c.length >= 3);
  const term = chunks[0];
  return logReportPath({
    ...(p.entity ? { entities: [p.entity] } : {}),
    ...(term ? { terms: [term.slice(0, 80)] } : {}),
    window: "24h",
  });
}
