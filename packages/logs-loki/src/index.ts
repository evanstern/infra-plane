// Loki log-query source (ADR-0033, spec 061 R2b): compiles the neutral query to LogQL and reads
// GET /loki/api/v1/query_range, nothing else. Read-only. One LogQL query runs per selector group
// (LogQL cannot OR stream selectors), in parallel, at most ten, merged newest first. Counts use
// `sum(count_over_time(...))`. Every failure leaves as a PortError; credentials never appear in a
// message, and the store's refusal text is redacted and cut. Endpoint shapes are recorded in
// specs/061-log-store/deviations.md as assumptions to verify against a live Loki.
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

export interface LokiOptions {
  /** The store name from configuration. */
  readonly name: string;
  /** Origin of Loki, for example "https://loki.example.internal"; a path prefix is kept. */
  readonly baseUrl: string;
  /** Sent as `Authorization: Bearer <token>` when set. */
  readonly token?: string;
  /** Basic auth; both are needed for the header to be sent. Wins over `token`. */
  readonly username?: string;
  readonly password?: string;
  /** Sent as `X-Scope-OrgID` (multi-tenant Loki) when set. */
  readonly tenant?: string;
  /** The store's retention in days, from configuration; the adapter cannot read it. */
  readonly retentionDays?: number;
  /** The label holding a line's level. Default `level`. */
  readonly levelLabel?: string;
  /** The label every stream carries, for a query with no selector. Default `host`. */
  readonly hostLabel?: string;
}

export interface CompileOptions {
  readonly levelLabel?: string;
  readonly hostLabel?: string;
}

/** Most groups (parallel queries) one query may carry. */
export const MAX_GROUPS = 10;

const LANGUAGE = "LogQL";
const ROUTE = "/loki/api/v1/query_range";
const MAX_MESSAGE_CHARS = 300;
const LABEL_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

const quote = (s: string): string =>
  `"${s
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")}"`;

const labelName = (n: string): string => {
  if (!LABEL_NAME.test(n)) throw new PortError("Invalid", `"${n}" is not a usable label name`);
  return n;
};

/** One LogQL log query per non-empty selector group; no groups means one host-regexp query. */
export const compileLogQL = (q: LogQuery, opts: CompileOptions = {}): string[] => {
  const levelLabel = labelName(opts.levelLabel ?? "level");
  const hostLabel = labelName(opts.hostLabel ?? "host");
  let pipeline = "";
  for (const t of q.terms) if (t !== "") pipeline += ` |= ${quote(t)}`;
  for (const t of q.excludeTerms) if (t !== "") pipeline += ` != ${quote(t)}`;
  if (q.level) pipeline += ` | ${levelLabel}=${quote(q.level)}`;
  const groups = q.selectors.filter((g) => g.length > 0);
  if (groups.length === 0) return [`{${hostLabel}=~".+"}${pipeline}`];
  return groups.map(
    (g) => `{${g.map((s) => `${labelName(s.label)}=${quote(s.value)}`).join(",")}}${pipeline}`,
  );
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

interface Entry {
  readonly ns: bigint;
  readonly line: StoreLogLine;
  readonly key: string;
}

export const createLokiSource = (opts: LokiOptions): LogQueryPort => {
  const base = new URL(opts.baseUrl);
  const prefix = base.pathname.replace(/\/+$/, "");
  const levelLabel = opts.levelLabel ?? "level";
  const compileOpts: CompileOptions = { levelLabel, hostLabel: opts.hostLabel ?? "host" };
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

  const get = async (params: URLSearchParams, deadline: Date): Promise<unknown> => {
    const remaining = deadline.getTime() - Date.now();
    if (remaining <= 0) throw new PortError("Unreachable", `${opts.name} read past its deadline`);
    const url = new URL(`${prefix}${ROUTE}`, base.origin);
    url.search = params.toString();
    const headers: Record<string, string> = { Accept: "application/json" };
    if (authorization) headers.Authorization = authorization;
    if (opts.tenant) headers["X-Scope-OrgID"] = opts.tenant;
    const timedOut = (err: unknown): boolean =>
      err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    let res: Response;
    try {
      res = await fetch(url, { method: "GET", headers, signal: AbortSignal.timeout(remaining) });
    } catch (err) {
      throw new PortError(
        "Unreachable",
        `${opts.name} unreachable: ${timedOut(err) ? "timed out" : "connection failed"}`,
      );
    }
    if (res.status === 401 || res.status === 403)
      throw new PortError("Forbidden", `${opts.name} refused the credential`);
    if (res.status === 429 || res.status >= 500)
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
    try {
      return JSON.parse(body);
    } catch {
      throw new PortError("Invalid", `${opts.name} returned an unreadable response`);
    }
  };

  const shape = (): PortError =>
    new PortError("Invalid", `${opts.name} returned an unexpected response shape`);

  const resultOf = (json: unknown, type: "streams" | "matrix"): unknown[] => {
    const o = json as {
      status?: unknown;
      data?: { resultType?: unknown; result?: unknown };
    } | null;
    if (
      !o ||
      o.status !== "success" ||
      o.data?.resultType !== type ||
      !Array.isArray(o.data.result)
    )
      throw shape();
    return o.data.result;
  };

  const nsParam = (d: Date): string => (BigInt(d.getTime()) * 1_000_000n).toString();

  const rangeParams = (query: string, from: Date, to: Date): URLSearchParams => {
    const p = new URLSearchParams();
    p.set("query", query);
    p.set("start", nsParam(from));
    p.set("end", nsParam(to));
    return p;
  };

  const readStreams = (json: unknown): Entry[] => {
    const out: Entry[] = [];
    for (const s of resultOf(json, "streams")) {
      const rec = s as { stream?: unknown; values?: unknown } | null;
      if (!rec || !Array.isArray(rec.values)) continue;
      const labels: Record<string, string> = {};
      if (rec.stream && typeof rec.stream === "object")
        for (const [k, v] of Object.entries(rec.stream)) if (typeof v === "string") labels[k] = v;
      const streamKey = JSON.stringify(Object.entries(labels).sort());
      for (const v of rec.values as unknown[]) {
        if (!Array.isArray(v) || typeof v[0] !== "string" || typeof v[1] !== "string") continue;
        if (!/^\d+$/.test(v[0])) continue;
        const ns = BigInt(v[0]);
        out.push({
          ns,
          key: `${v[0]}|${streamKey}|${v[1]}`,
          line: {
            at: new Date(Number(ns / 1_000_000n)),
            labels,
            level: levelOf(labels[levelLabel]),
            text: v[1],
          },
        });
      }
    }
    return out;
  };

  const logQuery = async (
    texts: string[],
    from: Date,
    to: Date,
    limit: number,
    deadline: Date,
  ): Promise<LogLinesResult> => {
    if (texts.length > MAX_GROUPS)
      throw new PortError(
        "Invalid",
        `${opts.name} queries at most ${MAX_GROUPS} entity groups at once, got ${texts.length}`,
      );
    const perGroup = await Promise.all(
      texts.map(async (text) => {
        const p = rangeParams(text, from, to);
        p.set("limit", String(limit + 1)); // one more than asked, to learn whether more exist
        p.set("direction", "backward");
        return readStreams(await get(p, deadline));
      }),
    );
    const seen = new Set<string>();
    const merged: Entry[] = [];
    for (const group of perGroup) {
      const before = new Set(seen);
      for (const e of group) {
        // A line two overlapping groups both match is one line; repeats inside a group stay.
        if (before.has(e.key)) continue;
        seen.add(e.key);
        merged.push(e);
      }
    }
    merged.sort((a, b) => (a.ns === b.ns ? 0 : a.ns < b.ns ? 1 : -1));
    return { lines: merged.slice(0, limit).map((e) => e.line), more: merged.length > limit };
  };

  return {
    name: opts.name,
    kind: "loki",
    capabilities: () => ({ ...caps }),
    compile(q) {
      const [first = "", ...rest] = compileLogQL(q, compileOpts);
      return rest.length > 0 ? `${first} (+${rest.length} more streams)` : first;
    },
    query(q, deadline) {
      return logQuery(compileLogQL(q, compileOpts), q.from, q.to, q.limit, deadline);
    },
    async countOverTime(q, stepSec, deadline) {
      const texts = compileLogQL(q, compileOpts);
      if (texts.length > MAX_GROUPS)
        throw new PortError(
          "Invalid",
          `${opts.name} queries at most ${MAX_GROUPS} entity groups at once, got ${texts.length}`,
        );
      const step = Math.max(1, Math.round(stepSec));
      const stepMs = step * 1000;
      // Points sit at epoch-aligned step ends; a point at t counts the step before it, so the
      // bucket starts at t minus the step. Edge buckets may hold lines up to one step outside
      // the window (deviation D9).
      const first = (Math.floor(q.from.getTime() / stepMs) + 1) * stepMs;
      const last = Math.max(first, Math.ceil(q.to.getTime() / stepMs) * stepMs);
      const sums = new Map<number, number>();
      const answers = await Promise.all(
        texts.map(async (text) => {
          const p = rangeParams(
            `sum(count_over_time(${text}[${step}s]))`,
            new Date(first),
            new Date(last),
          );
          p.set("step", `${step}s`);
          return resultOf(await get(p, deadline), "matrix");
        }),
      );
      for (const series of answers)
        for (const s of series) {
          const values = (s as { values?: unknown } | null)?.values;
          if (!Array.isArray(values)) continue;
          for (const v of values as unknown[]) {
            if (!Array.isArray(v)) continue;
            const t = typeof v[0] === "number" ? v[0] : Number.NaN;
            const n = typeof v[1] === "string" ? Number(v[1]) : Number.NaN;
            if (!Number.isFinite(t) || !Number.isFinite(n)) continue;
            const at = Math.round(t * 1000) - stepMs;
            sums.set(at, (sums.get(at) ?? 0) + Math.round(n));
          }
        }
      const out: LogCountBucket[] = [...sums.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([t, count]) => ({ at: new Date(t), count }));
      return out;
    },
    async queryNative(text, from, to, limit, deadline) {
      const t = text.trim();
      if (t === "") throw new PortError("Invalid", `${opts.name} needs a query text`);
      if (/^\s*(sum|count|rate|avg|min|max|topk|bottomk|bytes_|quantile)/.test(t))
        throw new PortError("Invalid", `${opts.name} native queries must be log queries`);
      return logQuery([t], from, to, limit, deadline);
    },
  };
};
