// A fixture VictoriaLogs, written from research R2 and recalled endpoint and field names; see
// specs/061-log-store/deviations.md for every assumption. It understands only the LogsQL subset
// the adapter compiles: field filters, quoted phrases, negation, nested parentheses with `or`, then the
// pipes `sort by (_time desc)` and `limit N`. No real store data: hosts, names and the token are
// invented. Listens on 127.0.0.1 on an ephemeral port.
import { createServer, type Server } from "node:http";

export const FIXTURE_TOKEN = "fixture-logs-token-do-not-leak";
export const basicHeader = (user: string, pass: string): string =>
  `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;

export interface FxLine {
  at: Date;
  /** Fields as the store holds them, `level` included. */
  fields: Record<string, string>;
  msg: string;
}

export interface FxRequest {
  method: string;
  path: string;
  params: URLSearchParams;
  auth: string | undefined;
}

class QueryError extends Error {}

type Expr =
  | { kind: "field"; name: string; value: string }
  | { kind: "and"; items: Expr[] }
  | { kind: "or"; items: Expr[] };

const holds = (e: Expr, labels: Record<string, string>): boolean =>
  e.kind === "field"
    ? labels[e.name] === e.value
    : e.kind === "and"
      ? e.items.every((x) => holds(x, labels))
      : e.items.some((x) => holds(x, labels));

interface Filters {
  fields: Expr[]; // AND of expressions
  terms: string[];
  not: string[];
  limit: number | null;
}

const readQuoted = (s: string, i: number): [string, number] => {
  let out = "";
  let k = i + 1;
  while (k < s.length) {
    const c = s[k];
    if (c === "\\") {
      const n = s[k + 1];
      out += n === "n" ? "\n" : (n ?? "");
      k += 2;
    } else if (c === '"') return [out, k + 1];
    else {
      out += c;
      k++;
    }
  }
  throw new QueryError("unterminated string in query");
};

const parseFilter = (query: string): Filters => {
  const [head, ...pipes] = query.split(/\s\|\s/);
  const f: Filters = { fields: [], terms: [], not: [], limit: null };
  for (const p of pipes) {
    const lim = /^limit (\d+)$/.exec(p.trim());
    if (lim?.[1]) f.limit = Number(lim[1]);
    else if (!/^sort by \(_time desc\)$/.test(p.trim()))
      throw new QueryError(`unsupported pipe: ${p}`);
  }
  const s = (head ?? "").trim();
  let i = 0;
  const skip = () => {
    while (s[i] === " ") i++;
  };
  const readField = (): { name: string; value: string } => {
    let name: string;
    if (s[i] === '"') [name, i] = readQuoted(s, i);
    else {
      const m = /^[A-Za-z_][\w.-]*/.exec(s.slice(i));
      if (!m) throw new QueryError(`cannot parse query at ${i}`);
      name = m[0];
      i += name.length;
    }
    if (s.slice(i, i + 2) !== ":=") throw new QueryError(`expected := at ${i}`);
    i += 2;
    if (s[i] !== '"') throw new QueryError(`expected a quoted value at ${i}`);
    let value: string;
    [value, i] = readQuoted(s, i);
    return { name, value };
  };
  if (s === "*" || s === "") return f;
  // sequence := atom* ; group := sequence ("or" sequence)* inside parentheses.
  const atom = (): Expr | null => {
    skip();
    if (i >= s.length || s[i] === ")") return null;
    if (s[i] === "(") {
      i++;
      const alts: Expr[] = [];
      for (;;) {
        alts.push({ kind: "and", items: sequence() });
        skip();
        if (s[i] === ")") {
          i++;
          break;
        }
        if (s.slice(i, i + 3) !== "or ") throw new QueryError(`expected or or ) at ${i}`);
        i += 3;
      }
      return alts.length === 1 ? (alts[0] as Expr) : { kind: "or", items: alts };
    }
    if (s[i] === '"' && !s.slice(i).match(/^"(?:[^"\\]|\\.)*":=/)) {
      let t: string;
      [t, i] = readQuoted(s, i);
      f.terms.push(t);
      return atom();
    }
    if (s[i] === "-" && s[i + 1] === '"') {
      let t: string;
      [t, i] = readQuoted(s, i + 1);
      f.not.push(t);
      return atom();
    }
    return { kind: "field", ...readField() };
  };
  const sequence = (): Expr[] => {
    const items: Expr[] = [];
    for (;;) {
      skip();
      if (s.slice(i, i + 3) === "or ") break;
      const a = atom();
      if (a === null) break;
      items.push(a);
    }
    return items;
  };
  f.fields = sequence();
  skip();
  if (i < s.length) throw new QueryError(`cannot parse query at ${i}`);
  return f;
};

export interface VictoriaFixture {
  readonly url: string;
  readonly requests: FxRequest[];
  /** Every request answers this status; null restores normal service. */
  failAll(status: number | null): void;
  /** Answers 200 with this raw body on the query route; null restores. */
  garble(body: string | null): void;
  /** Requests hang without an answer while on. */
  stall(on: boolean): void;
  close(): Promise<void>;
}

export const startVictoriaFixture = (
  opts: { token?: string; basic?: { user: string; pass: string }; lines?: FxLine[] } = {},
): Promise<VictoriaFixture> =>
  new Promise((resolve, reject) => {
    const lines = opts.lines ?? [];
    const requests: FxRequest[] = [];
    let failing: number | null = null;
    let garbled: string | null = null;
    let stalled = false;

    const run = (params: URLSearchParams): { f: Filters; hits: FxLine[] } => {
      const f = parseFilter(params.get("query") ?? "");
      const start = Date.parse(params.get("start") ?? "");
      const end = Date.parse(params.get("end") ?? "");
      const hits = lines
        .filter((l) => {
          const t = l.at.getTime();
          if (t < start || t > end) return false;
          for (const e of f.fields) if (!holds(e, l.fields)) return false;
          const lower = l.msg.toLowerCase();
          if (!f.terms.every((t2) => lower.includes(t2.toLowerCase()))) return false;
          return !f.not.some((t2) => lower.includes(t2.toLowerCase()));
        })
        .sort((a, b) => b.at.getTime() - a.at.getTime());
      return { f, hits };
    };

    const server: Server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const params = new URLSearchParams(url.search);
        for (const [k, v] of new URLSearchParams(Buffer.concat(chunks).toString("utf8")))
          params.set(k, v);
        requests.push({
          method: req.method ?? "GET",
          path: url.pathname,
          params,
          auth: req.headers.authorization,
        });
        if (stalled) return;
        if (failing !== null) return void res.writeHead(failing).end("failing\n");
        const want = opts.token
          ? `Bearer ${opts.token}`
          : opts.basic
            ? basicHeader(opts.basic.user, opts.basic.pass)
            : null;
        if (want && req.headers.authorization !== want)
          return void res.writeHead(401).end("unauthorized\n");
        try {
          if (url.pathname === "/select/logsql/query") {
            if (garbled !== null) return void res.writeHead(200).end(garbled);
            const { f, hits } = run(params);
            const cap = Math.min(
              f.limit ?? Number.POSITIVE_INFINITY,
              Number(params.get("limit") ?? "1e9"),
            );
            const body = hits
              .slice(0, cap)
              .map((l) =>
                JSON.stringify({
                  _time: l.at.toISOString(),
                  _msg: l.msg,
                  _stream: `{host="${l.fields.host ?? ""}"}`,
                  _stream_id: "0000000000000000",
                  ...l.fields,
                }),
              )
              .join("\n");
            return void res.writeHead(200, { "content-type": "application/stream+json" }).end(body);
          }
          if (url.pathname === "/select/logsql/hits") {
            const m = /^(\d+)s$/.exec(params.get("step") ?? "");
            if (!m?.[1]) throw new QueryError("bad step");
            const stepMs = Number(m[1]) * 1000;
            const { hits } = run(params);
            const counts = new Map<number, number>();
            for (const l of hits) {
              const k = Math.floor(l.at.getTime() / stepMs) * stepMs;
              counts.set(k, (counts.get(k) ?? 0) + 1);
            }
            const keys = [...counts.keys()].sort((a, b) => a - b);
            return void res.writeHead(200, { "content-type": "application/json" }).end(
              JSON.stringify({
                hits: [
                  {
                    fields: {},
                    timestamps: keys.map((k) => new Date(k).toISOString()),
                    values: keys.map((k) => counts.get(k)),
                    total: hits.length,
                  },
                ],
              }),
            );
          }
          res.writeHead(404).end("not found\n");
        } catch (err) {
          if (err instanceof QueryError)
            return void res.writeHead(400).end(`cannot parse query: ${err.message}\n`);
          res.writeHead(500).end("error\n");
        }
      });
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
    fields: level ? { ...base, level } : { ...base },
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
