// The Pi-hole adapter (ADR-0062, spec 074, R3, R4): local DNS records over the v6 REST API. Session
// auth: POST /api/auth with the app password gives a sid, sent as X-FTL-SID, and the session is
// closed after each call. A record is only ever changed or removed when it is in the managed set
// (names this adapter created, plus the set the caller supplies from the `dns-managed` record), or
// the change adopts it; an entry that holds several names is listed but never edited. The password
// is named by env variable or file path, read at call time, sent only in the auth request body, and
// never put in a message, log or return value. Errors are one of six words with fixed messages.
import { readFileSync } from "node:fs";
import {
  type ChangeResult,
  type DnsChange,
  type DnsRecord,
  type DnsRecordsPort,
  dnsKey,
  isNetworkError,
  NetworkError,
  type NetworkErrorWord,
} from "@infra-plane/core";
import {
  isIpv4,
  isIpv6,
  type LiveEntry,
  NAME,
  parseCnames,
  parseHosts,
  parseSid,
} from "./parse.js";

export interface PiholeOptions {
  readonly id: string;
  /** The base URL, for example `http://pihole.example.internal`. */
  readonly url: string;
  /** The name of the environment variable that holds the app password. */
  readonly passwordEnv?: string;
  /** A file that holds the app password (its last newline is dropped). */
  readonly passwordFile?: string;
  /** The names of the managed set, `<name> <type>`; read at each apply. */
  readonly managed?: () => readonly string[];
  /** Injected for tests, and for a CA file the wiring turns into a dispatcher. Default: global fetch. */
  readonly fetch?: typeof fetch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly readFile?: (path: string) => string;
}

const MESSAGES: Record<NetworkErrorWord, string> = {
  unreachable: "the DNS server could not be reached",
  auth: "the DNS server refused the credential",
  timeout: "the DNS call did not finish before its deadline",
  refused: "the DNS server refused the request",
  conflict: "the record is not what was expected",
  unparseable: "the DNS server answered in a form this adapter cannot read",
};

const fail = (word: NetworkErrorWord): NetworkError => new NetworkError(word, MESSAGES[word]);

const sortKey = (r: DnsRecord): string => dnsKey(r);

export const createPiholeDns = (opts: PiholeOptions): DnsRecordsPort => {
  const base = opts.url.replace(/\/+$/, "");
  const doFetch = opts.fetch ?? fetch;
  const env = opts.env ?? process.env;
  const readText = opts.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  const created = new Set<string>();

  const password = (): string => {
    let v: string | undefined;
    if (opts.passwordEnv) v = env[opts.passwordEnv];
    else if (opts.passwordFile) {
      try {
        v = readText(opts.passwordFile).replace(/\r?\n$/, "");
      } catch {
        v = undefined;
      }
    }
    if (!v) throw fail("auth");
    return v;
  };

  const guard = (deadline: Date): number => {
    const ms = deadline.getTime() - Date.now();
    if (ms <= 0) throw fail("timeout");
    return ms;
  };

  /** One HTTP call. The response body is parsed, never echoed. */
  const call = async (
    method: string,
    path: string,
    deadline: Date,
    init: { sid?: string; json?: unknown } = {},
  ): Promise<{ status: number; body: unknown }> => {
    const ms = guard(deadline);
    const headers: Record<string, string> = { accept: "application/json" };
    if (init.sid) headers["X-FTL-SID"] = init.sid;
    if (init.json !== undefined) headers["content-type"] = "application/json";
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers,
        ...(init.json !== undefined ? { body: JSON.stringify(init.json) } : {}),
        signal: AbortSignal.timeout(ms),
      });
    } catch (e) {
      const name = (e as { name?: unknown } | null)?.name;
      throw fail(name === "TimeoutError" || name === "AbortError" ? "timeout" : "unreachable");
    }
    let body: unknown = null;
    const text = await res.text().catch(() => "");
    if (text !== "") {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    return { status: res.status, body };
  };

  const statusWord = (status: number): NetworkErrorWord | null => {
    if (status >= 200 && status < 300) return null;
    if (status === 401 || status === 403) return "auth";
    if (status === 404) return "conflict";
    if (status >= 500) return "unreachable";
    return "refused";
  };

  const withSession = async <T>(deadline: Date, fn: (sid: string) => Promise<T>): Promise<T> => {
    guard(deadline);
    const auth = await call("POST", "/api/auth", deadline, { json: { password: password() } });
    const w = statusWord(auth.status);
    if (w) throw fail(w === "conflict" ? "refused" : w);
    const sid = parseSid(auth.body);
    try {
      return await fn(sid);
    } finally {
      await call("DELETE", "/api/auth", new Date(Date.now() + 2000), { sid }).catch(
        () => undefined,
      );
    }
  };

  const readEntries = async (sid: string, deadline: Date): Promise<LiveEntry[]> => {
    const hosts = await call("GET", "/api/config/dns/hosts", deadline, { sid });
    const hw = statusWord(hosts.status);
    if (hw) throw fail(hw === "conflict" ? "refused" : hw);
    const cn = await call("GET", "/api/config/dns/cnameRecords", deadline, { sid });
    const cw = statusWord(cn.status);
    if (cw) throw fail(cw === "conflict" ? "refused" : cw);
    return [...parseHosts(hosts.body), ...parseCnames(cn.body)];
  };

  const pathFor = (r: DnsRecord): string => {
    const entry = r.type === "CNAME" ? `${r.name},${r.value}` : `${r.value} ${r.name}`;
    const kind = r.type === "CNAME" ? "cnameRecords" : "hosts";
    return `/api/config/dns/${kind}/${encodeURIComponent(entry)}`;
  };

  /** A record the adapter may send: a valid name and a value that fits the type. */
  const valid = (r: DnsRecord): boolean =>
    NAME.test(r.name) &&
    (r.type === "A" ? isIpv4(r.value) : r.type === "AAAA" ? isIpv6(r.value) : NAME.test(r.value));

  const put = async (
    r: DnsRecord,
    sid: string,
    deadline: Date,
  ): Promise<NetworkErrorWord | null> => {
    const res = await call("PUT", pathFor(r), deadline, { sid });
    const w = statusWord(res.status);
    return w === "conflict" ? "refused" : w;
  };
  const del = async (r: DnsRecord, sid: string, deadline: Date): Promise<NetworkErrorWord | null> =>
    statusWord((await call("DELETE", pathFor(r), deadline, { sid })).status);

  return {
    describe: () => ({ id: opts.id, adapter: "pihole" }),

    async listLive(deadline) {
      return withSession(deadline, async (sid) =>
        (await readEntries(sid, deadline))
          .map((e) => e.record)
          .sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : sortKey(a) > sortKey(b) ? 1 : 0)),
      );
    },

    async apply(changes: readonly DnsChange[], deadline) {
      guard(deadline);
      return withSession(deadline, async (sid) => {
        const managed = new Set([...(opts.managed?.() ?? []), ...created]);
        const out: ChangeResult[] = [];
        for (const c of changes) {
          const item = dnsKey(c);
          const res = (ok: boolean, errorWord: NetworkErrorWord | null): void => {
            out.push({ item, op: c.op, ok, errorWord });
          };
          const next: DnsRecord = { name: c.name, type: c.type, value: c.value ?? "" };
          if (c.op !== "remove" && !valid(next)) {
            res(false, "refused");
            continue;
          }
          if (!NAME.test(c.name)) {
            res(false, "refused");
            continue;
          }
          // Re-read for every change: the server is the only truth about what is live.
          const live = (await readEntries(sid, deadline)).filter((e) => dnsKey(e.record) === item);
          const cur = live[0];
          if (c.op === "add") {
            if (cur) {
              res(false, "conflict");
              continue;
            }
            const w = await put(next, sid, deadline);
            if (!w) created.add(item);
            res(w === null, w);
            continue;
          }
          const allowed = managed.has(item) || (c.op === "change" && c.adopt);
          if (!cur || cur.record.value !== c.previous || !cur.exact || !allowed) {
            res(false, "conflict");
            continue;
          }
          if (c.op === "remove") {
            const w = await del(cur.record, sid, deadline);
            if (!w) created.delete(item);
            res(w === null, w);
            continue;
          }
          const dw = await del(cur.record, sid, deadline);
          if (dw) {
            res(false, dw);
            continue;
          }
          const pw = await put(next, sid, deadline);
          if (pw) {
            // Put the old record back so a failed change loses nothing.
            await put(cur.record, sid, deadline).catch(() => undefined);
            res(false, pw);
            continue;
          }
          if (c.adopt) created.add(item);
          res(true, null);
        }
        return out;
      }).catch((e: unknown) => {
        if (isNetworkError(e)) throw e;
        throw fail("unreachable");
      });
    },
  };
};
