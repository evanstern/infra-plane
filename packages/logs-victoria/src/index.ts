// VictoriaLogs log-query source (ADR-0033, spec 061 R2): compiles the neutral query to LogsQL and
// reads /select/logsql/query and /select/logsql/hits. Read-only: it only ever asks those two
// routes. Every failure leaves as a PortError; credentials never appear in a message, and the
// store's own refusal text is redacted and cut. Endpoints and field names are recorded in
// specs/061-log-store/deviations.md as assumptions to verify against a live VictoriaLogs.
import {
  type LogCountBucket,
  type LogLevel,
  type LogLinesResult,
  type LogQuery,
  type LogQueryPort,
  type LogStoreCapabilities,
  PortError,
  redactSecrets,
  type StoreLogLine,
} from "@infra-plane/core";

export interface VictoriaLogsOptions {
  /** The store name from configuration. */
  readonly name: string;
  /** Origin of VictoriaLogs, for example "https://logs.example.internal"; a path prefix is kept. */
  readonly baseUrl: string;
  /** Sent as `Authorization: Bearer <token>` when set. */
  readonly token?: string;
  /** Basic auth; both are needed for the header to be sent. Wins over `token`. */
  readonly username?: string;
  readonly password?: string;
  /** The store's retention in days, from configuration; the adapter cannot read it. */
  readonly retentionDays?: number;
  /** The field holding a line's level. Default `level`. */
  readonly levelField?: string;
}

export interface CompileOptions {
  readonly levelField?: string;
}

const LANGUAGE = "LogsQL";
const QUERY_ROUTE = "/select/logsql/query";
const HITS_ROUTE = "/select/logsql/hits";
const MAX_MESSAGE_CHARS = 300;

const quote = (s: string): string =>
  `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r")}"`;
const fieldName = (n: string): string => (/^[A-Za-z_][\w.-]*$/.test(n) ? n : quote(n));

/** The filter part of a query; the time range travels as start and end, never in the text. */
export const compileLogsQL = (q: LogQuery, opts: CompileOptions = {}): string => {
  const parts: string[] = [];
  // AND inside a group (adjacent filters), OR between groups.
  const groups = q.selectors
    .filter((g) => g.length > 0)
    .map((g) => {
      const text = g.map((s) => `${fieldName(s.label)}:=${quote(s.value)}`).join(" ");
      return g.length > 1 ? `(${text})` : text;
    });
  if (groups.length === 1) parts.push(groups[0] ?? "");
  else if (groups.length > 1) parts.push(`(${groups.join(" or ")})`);
  for (const t of q.terms) if (t !== "") parts.push(quote(t));
  for (const t of q.excludeTerms) if (t !== "") parts.push(`-${quote(t)}`);
  if (q.level) parts.push(`${fieldName(opts.levelField ?? "level")}:=${quote(q.level)}`);
  return parts.length > 0 ? parts.join(" ") : "*";
};

const LEVEL_NAMES: Record<string, LogLevel> = {
  error: "error",
  err: "error",
  fatal: "error",
  critical: "error",
  crit: "error",
  warn: "warn",
  warning: "warn",
  info: "info",
  notice: "info",
  debug: "debug",
  trace: "debug",
};
const levelOf = (v: unknown): LogLevel | null =>
  typeof v === "string" ? (LEVEL_NAMES[v.toLowerCase()] ?? null) : null;

export const createVictoriaLogsSource = (opts: VictoriaLogsOptions): LogQueryPort => {
  const base = new URL(opts.baseUrl);
  const prefix = base.pathname.replace(/\/+$/, "");
  const levelField = opts.levelField ?? "level";
  const authorization =
    opts.username !== undefined && opts.password !== undefined
      ? `Basic ${Buffer.from(`${opts.username}:${opts.password}`).toString("base64")}`
      : opts.token
        ? `Bearer ${opts.token}`
        : null;
  const caps: LogStoreCapabilities = {
    nativeQuery: true,
    language: LANGUAGE,
    retentionDays: opts.retentionDays ?? null,
    labels: true,
  };

  const scrub = (text: string): string => {
    let t = redactSecrets(text);
    for (const secret of [opts.token, opts.password])
      if (secret) t = t.split(secret).join("[redacted]");
    t = t.replace(/\s+/g, " ").trim();
    return t.length > MAX_MESSAGE_CHARS ? `${t.slice(0, MAX_MESSAGE_CHARS)}…` : t;
  };

  const post = async (route: string, params: URLSearchParams, deadline: Date): Promise<string> => {
    const remaining = deadline.getTime() - Date.now();
    if (remaining <= 0) throw new PortError("Unreachable", `${opts.name} read past its deadline`);
    const url = new URL(`${prefix}${route}`, base.origin);
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    };
    if (authorization) headers.Authorization = authorization;
    const timedOut = (err: unknown): boolean =>
      err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers,
        body: params.toString(),
        signal: AbortSignal.timeout(remaining),
      });
    } catch (err) {
      throw new PortError(
        "Unreachable",
        `${opts.name} unreachable: ${timedOut(err) ? "timed out" : "connection failed"}`,
      );
    }
    if (res.status === 401 || res.status === 403)
      throw new PortError("Forbidden", `${opts.name} refused the credential`);
    if (res.status >= 500)
      throw new PortError("Unreachable", `${opts.name} answered ${res.status}`);
    let body: string;
    try {
      body = await res.text();
    } catch (err) {
      throw new PortError(
        timedOut(err) ? "Unreachable" : "Invalid",
        `${opts.name} returned an unreadable response`,
      );
    }
    if (res.status < 200 || res.status >= 300) {
      const why = scrub(body);
      throw new PortError(
        "Invalid",
        `${opts.name} refused the query (${res.status})${why ? `: ${why}` : ""}`,
      );
    }
    return body;
  };

  const range = (from: Date, to: Date, query: string): URLSearchParams => {
    const p = new URLSearchParams();
    p.set("query", query);
    p.set("start", from.toISOString());
    p.set("end", to.toISOString());
    return p;
  };

  const parseLines = (body: string, limit: number): LogLinesResult => {
    const out: StoreLogLine[] = [];
    for (const raw of body.split("\n")) {
      const row = raw.trim();
      if (row === "") continue;
      let o: unknown;
      try {
        o = JSON.parse(row);
      } catch {
        throw new PortError("Invalid", `${opts.name} returned an unreadable response`);
      }
      if (o === null || typeof o !== "object" || Array.isArray(o))
        throw new PortError("Invalid", `${opts.name} returned an unexpected response shape`);
      const rec = o as Record<string, unknown>;
      const at = typeof rec._time === "string" ? Date.parse(rec._time) : Number.NaN;
      if (Number.isNaN(at) || typeof rec._msg !== "string") continue;
      const labels: Record<string, string> = {};
      for (const [k, v] of Object.entries(rec))
        if (!k.startsWith("_") && typeof v === "string") labels[k] = v;
      out.push({ at: new Date(at), labels, level: levelOf(rec[levelField]), text: rec._msg });
    }
    out.sort((a, b) => b.at.getTime() - a.at.getTime());
    return { lines: out.slice(0, limit), more: out.length > limit };
  };

  const compile = (q: LogQuery): string => compileLogsQL(q, { levelField });

  return {
    name: opts.name,
    kind: "victorialogs",
    capabilities: () => ({ ...caps }),
    compile,
    async query(q, deadline) {
      // One more than asked, to learn whether more exist.
      const text = `${compile(q)} | sort by (_time desc) | limit ${q.limit + 1}`;
      const body = await post(QUERY_ROUTE, range(q.from, q.to, text), deadline);
      return parseLines(body, q.limit);
    },
    async countOverTime(q, stepSec, deadline) {
      const p = range(q.from, q.to, compile(q));
      p.set("step", `${Math.max(1, Math.round(stepSec))}s`);
      const body = await post(HITS_ROUTE, p, deadline);
      let json: unknown;
      try {
        json = JSON.parse(body);
      } catch {
        throw new PortError("Invalid", `${opts.name} returned an unreadable response`);
      }
      const hits = (json as { hits?: unknown } | null)?.hits;
      if (!Array.isArray(hits))
        throw new PortError("Invalid", `${opts.name} returned an unexpected response shape`);
      const sums = new Map<number, number>();
      for (const h of hits as { timestamps?: unknown; values?: unknown }[]) {
        if (!Array.isArray(h?.timestamps) || !Array.isArray(h?.values)) continue;
        h.timestamps.forEach((ts: unknown, i: number) => {
          const t = typeof ts === "string" ? Date.parse(ts) : Number.NaN;
          const v = h.values?.[i as never];
          if (Number.isNaN(t) || typeof v !== "number") return;
          sums.set(t, (sums.get(t) ?? 0) + v);
        });
      }
      const out: LogCountBucket[] = [...sums.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([t, count]) => ({ at: new Date(t), count }));
      return out;
    },
    async queryNative(text, from, to, limit, deadline) {
      if (text.trim() === "") throw new PortError("Invalid", `${opts.name} needs a query text`);
      const p = range(from, to, text);
      p.set("limit", String(limit + 1));
      return parseLines(await post(QUERY_ROUTE, p, deadline), limit);
    },
  };
};
