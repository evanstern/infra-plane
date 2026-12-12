// The Logs report's address (spec 061): a query in the URL, so "Open full size" and links work.
// One encoding for the core (which builds the link) and the web app (which reads it back).
import {
  LOG_LEVELS,
  LOG_WINDOWS,
  type LogLevelName,
  type LogQueryInput,
  type LogWindow,
} from "./logs.js";

export const LOG_REPORT_PATH = "/estate/reports/logs";

const asLevel = (v: string | null): LogLevelName | undefined =>
  (LOG_LEVELS as readonly string[]).includes(v ?? "") ? (v as LogLevelName) : undefined;
const asWindow = (v: string | null): LogWindow | undefined =>
  (LOG_WINDOWS as readonly string[]).includes(v ?? "") ? (v as LogWindow) : undefined;
const asTime = (v: string | null): string | undefined => {
  if (v === null || Number.isNaN(Date.parse(v))) return undefined;
  return new Date(v).toISOString();
};

/** The report's search string (with no leading "?") for a query; empty for an empty query. */
export const logReportSearch = (q: LogQueryInput): string => {
  const p = new URLSearchParams();
  for (const e of q.entities ?? []) p.append("entity", e);
  for (const t of q.terms ?? []) p.append("term", t);
  for (const x of q.exclude ?? []) p.append("exclude", x);
  if (q.level) p.set("level", q.level);
  if (q.from) p.set("from", q.from);
  if (q.to) p.set("to", q.to);
  if (!q.from && !q.to && q.window) p.set("window", q.window);
  return p.toString();
};

/** The path of the Logs report for a query. */
export const logReportPath = (q: LogQueryInput = {}): string => {
  const s = logReportSearch(q);
  return s === "" ? LOG_REPORT_PATH : `${LOG_REPORT_PATH}?${s}`;
};

/** The query a report address carries; fields that are missing or malformed are left out. */
export const logQueryFromSearch = (search: URLSearchParams | string): LogQueryInput => {
  const p = typeof search === "string" ? new URLSearchParams(search) : search;
  const list = (k: string) => p.getAll(k).filter((v) => v !== "");
  const entities = list("entity");
  const terms = list("term");
  const exclude = list("exclude");
  const level = asLevel(p.get("level"));
  const from = asTime(p.get("from"));
  const to = asTime(p.get("to"));
  const window = asWindow(p.get("window"));
  return {
    ...(entities.length > 0 ? { entities } : {}),
    ...(terms.length > 0 ? { terms } : {}),
    ...(exclude.length > 0 ? { exclude } : {}),
    ...(level ? { level } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(!from && !to && window ? { window } : {}),
  };
};
