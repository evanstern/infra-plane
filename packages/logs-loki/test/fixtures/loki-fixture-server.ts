// A fixture Loki, written from research R2b and recalled endpoint shapes; see
// specs/061-log-store/deviations.md for every assumption. It answers only
// GET /loki/api/v1/query_range, for the LogQL subset the adapter compiles: a stream selector with
// `=` and `=~".+"` matchers, then `|= "x"`, `!= "x"` and `| label="v"` stages, optionally wrapped
// as `sum(count_over_time(<log query>[Ns]))` for counts. No real store data: hosts, names and the
// token are invented. `start` is inclusive and `end` exclusive. Listens on 127.0.0.1.
import { createServer, type Server } from "node:http";

export const FIXTURE_TOKEN = "fixture-loki-token-do-not-leak";
export const FIXTURE_TENANT = "fixture-tenant";
export const basicHeader = (user: string, pass: string): string =>
  `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;

export interface FxLine {
  at: Date;
  /** Stream labels, `level` included when the line has one. */
  labels: Record<string, string>;
  msg: string;
}

export interface FxRequest {
  method: string;
  path: string;
  params: URLSearchParams;
  auth: string | undefined;
  tenant: string | undefined;
}

class QueryError extends Error {}

interface Matcher {
  name: string;
  value: string;
  regexAny: boolean;
}
interface Parsed {
  matchers: Matcher[];
  terms: string[];
  not: string[];
  labelFilters: { name: string; value: string }[];
  /** Set for a metric query. */
  rangeSec: number | null;
}

const readQuoted = (s: string, i: number): [string, number] => {
  if (s[i] !== '"') throw new QueryError(`expected a quoted string at ${i}`);
  let out = "";
  let k = i + 1;
  while (k < s.length) {
    const c = s[k];
    if (c === "\\") {
      const n = s[k + 1];
      out += n === "n" ? "\n" : n === "r" ? "\r" : n === "t" ? "\t" : (n ?? "");
      k += 2;
    } else if (c === '"') return [out, k + 1];
    else {
      out += c;
      k++;
    }
  }
  throw new QueryError("unterminated string");
};

export const parseLogQL = (query: string): Parsed => {
  let s = query.trim();
  let rangeSec: number | null = null;
  const metric = /^sum\(count_over_time\(([\s\S]*)\[(\d+)s\]\)\)$/.exec(s);
  if (metric?.[1] && metric[2]) {
    s = metric[1].trim();
    rangeSec = Number(metric[2]);
  }
  const out: Parsed = { matchers: [], terms: [], not: [], labelFilters: [], rangeSec };
  let i = 0;
  const skip = () => {
    while (s[i] === " ") i++;
  };
  if (s[i] !== "{") throw new QueryError(`parse error at line 1, col ${i + 1}: expected {`);
  i++;
  for (;;) {
    skip();
    if (s[i] === "}") {
      i++;
      break;
    }
    const m = /^([A-Za-z_][A-Za-z0-9_]*)(=~|=)/.exec(s.slice(i));
    if (!m?.[1] || !m[2]) throw new QueryError(`parse error at line 1, col ${i + 1}: bad matcher`);
    i += m[0].length;
    let value: string;
    [value, i] = readQuoted(s, i);
    if (m[2] === "=~" && value !== ".+")
      throw new QueryError('only =~".+" is supported by this fixture');
    out.matchers.push({ name: m[1], value, regexAny: m[2] === "=~" });
    skip();
    if (s[i] === ",") i++;
    else if (s[i] !== "}")
      throw new QueryError(`parse error at line 1, col ${i + 1}: expected , or }`);
  }
  if (out.matchers.length === 0 || out.matchers.every((m) => m.regexAny && m.value === ""))
    throw new QueryError(
      "queries require at least one regexp or equality matcher that does not have an empty-compatible value",
    );
  for (;;) {
    skip();
    if (i >= s.length) break;
    if (s.startsWith("|=", i)) {
      i += 2;
      skip();
      let t: string;
      [t, i] = readQuoted(s, i);
      out.terms.push(t);
    } else if (s.startsWith("!=", i)) {
      i += 2;
      skip();
      let t: string;
      [t, i] = readQuoted(s, i);
      out.not.push(t);
    } else if (s[i] === "|") {
      i++;
      skip();
      const m = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(s.slice(i));
      if (!m?.[1]) throw new QueryError(`parse error at line 1, col ${i + 1}: bad stage`);
      i += m[0].length;
      let value: string;
      [value, i] = readQuoted(s, i);
      out.labelFilters.push({ name: m[1], value });
    } else throw new QueryError(`parse error at line 1, col ${i + 1}: unexpected text`);
  }
  return out;
};

const ns = (ms: number): string => (BigInt(ms) * 1_000_000n).toString();
const msOf = (nsText: string | null): number => {
  if (nsText === null || !/^\d+$/.test(nsText)) throw new QueryError("bad time");
  return Number(BigInt(nsText) / 1_000_000n);
};

export interface LokiFixture {
  readonly url: string;
  readonly requests: FxRequest[];
  /** Every request answers this status; null restores normal service. */
  failAll(status: number | null): void;
  /** Answers 200 with this raw body on query_range; null restores. */
  garble(body: string | null): void;
  /** Requests hang without an answer while on. */
  stall(on: boolean): void;
  close(): Promise<void>;
}

export const startLokiFixture = (
  opts: {
    token?: string;
    basic?: { user: string; pass: string };
    tenant?: string;
    lines?: FxLine[];
    /** Delay every answer by this many ms (for the parallelism test). */
    delayMs?: number;
  } = {},
): Promise<LokiFixture> =>
  new Promise((resolve, reject) => {
    const lines = opts.lines ?? [];
    const requests: FxRequest[] = [];
    let failing: number | null = null;
    let garbled: string | null = null;
    let stalled = false;

    const select = (p: Parsed, start: number, end: number): FxLine[] =>
      lines
        .filter((l) => {
          const t = l.at.getTime();
          if (t < start || t >= end) return false;
          for (const m of p.matchers)
            if (m.regexAny ? (l.labels[m.name] ?? "") === "" : l.labels[m.name] !== m.value)
              return false;
          for (const f of p.labelFilters) if (l.labels[f.name] !== f.value) return false;
          if (!p.terms.every((t2) => l.msg.includes(t2))) return false;
          return !p.not.some((t2) => l.msg.includes(t2));
        })
        .sort((a, b) => b.at.getTime() - a.at.getTime());

    const server: Server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      requests.push({
        method: req.method ?? "GET",
        path: url.pathname,
        params: url.searchParams,
        auth: req.headers.authorization,
        tenant: req.headers["x-scope-orgid"] as string | undefined,
      });
      if (stalled) return;
      const answer = (): void => {
        if (failing !== null) return void res.writeHead(failing).end("failing\n");
        const want = opts.token
          ? `Bearer ${opts.token}`
          : opts.basic
            ? basicHeader(opts.basic.user, opts.basic.pass)
            : null;
        if (want && req.headers.authorization !== want)
          return void res.writeHead(401).end("unauthorized\n");
        if (opts.tenant && req.headers["x-scope-orgid"] !== opts.tenant)
          return void res.writeHead(401).end("no org id\n");
        if (url.pathname !== "/loki/api/v1/query_range" || req.method !== "GET")
          return void res.writeHead(404).end("not found\n");
        if (garbled !== null) return void res.writeHead(200).end(garbled);
        try {
          const p = url.searchParams;
          const parsed = parseLogQL(p.get("query") ?? "");
          const start = msOf(p.get("start"));
          const end = msOf(p.get("end"));
          if (parsed.rangeSec !== null) {
            const stepM = /^(\d+)s$/.exec(p.get("step") ?? "");
            if (!stepM?.[1]) throw new QueryError("bad step");
            const stepMs = Number(stepM[1]) * 1000;
            const rangeMs = parsed.rangeSec * 1000;
            const values: [number, string][] = [];
            for (let t = start; t <= end; t += stepMs) {
              const n = select(parsed, t - rangeMs + 1, t + 1).length;
              if (n > 0) values.push([t / 1000, String(n)]);
            }
            return void res.writeHead(200, { "content-type": "application/json" }).end(
              JSON.stringify({
                status: "success",
                data: {
                  resultType: "matrix",
                  result: values.length > 0 ? [{ metric: {}, values }] : [],
                },
              }),
            );
          }
          const limit = Number(p.get("limit") ?? "100");
          const hits = select(parsed, start, end);
          const forward = p.get("direction") === "forward";
          if (forward) hits.reverse();
          const streams = new Map<string, { stream: Record<string, string>; values: string[][] }>();
          for (const l of hits.slice(0, limit)) {
            const key = JSON.stringify(Object.entries(l.labels).sort());
            const s = streams.get(key) ?? { stream: { ...l.labels }, values: [] };
            s.values.push([ns(l.at.getTime()), l.msg]);
            streams.set(key, s);
          }
          res.writeHead(200, { "content-type": "application/json" }).end(
            JSON.stringify({
              status: "success",
              data: { resultType: "streams", result: [...streams.values()], stats: {} },
            }),
          );
        } catch (err) {
          if (err instanceof QueryError)
            return void res.writeHead(400).end(`parse error: ${err.message}\n`);
          res.writeHead(500).end("error\n");
        }
      };
      if (opts.delayMs) setTimeout(answer, opts.delayMs);
      else answer();
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        requests,
        failAll: (s) => {
          failing = s;
        },
        garble: (b) => {
          garbled = b;
        },
        stall: (on) => {
          stalled = on;
        },
        close: () =>
          new Promise<void>((r) => {
            server.closeAllConnections();
            server.close(() => r());
          }),
      });
    });
  });

const MIN = 60_000;
/** Seed lines relative to `now`: six on shop-web-1 (two with "error"), two on shop-cache-1. */
export const seedLines = (now: number): FxLine[] => {
  const web = { host: "docker-example-01", container_name: "shop-web-1" };
  const cache = { host: "docker-example-01", container_name: "shop-cache-1" };
  const mk = (
    ageMin: number,
    base: Record<string, string>,
    level: string | null,
    msg: string,
  ): FxLine => ({
    at: new Date(now - ageMin * MIN),
    labels: level ? { ...base, level } : { ...base },
    msg,
  });
  return [
    mk(5, web, "error", "error: payment gateway timeout after 3000ms"),
    mk(20, web, "info", "GET /items/4 200 in 12ms"),
    mk(50, web, "ERROR", 'error: payment "gateway" timeout after 3100ms'),
    mk(70, web, "warning", "slow query took 900 ms"),
    mk(90, web, "info", "GET /items/9 200 in 9ms"),
    mk(110, web, null, "started worker 7"),
    mk(10, cache, "info", "cache warm"),
    mk(30, cache, "warn", "cache miss ratio high"),
  ];
};
