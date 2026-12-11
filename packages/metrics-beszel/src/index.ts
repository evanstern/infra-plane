// Beszel metrics source (ADR-0027, spec 045 R4): Beszel is PocketBase-based. Signs in with an
// identity and password (from environment variables the configuration names, resolved by the
// caller), then reads the `systems` and `container_stats` collections. Read-only: the only POST is
// the sign-in. Every failure leaves as a PortError; the identity, password and token never appear in
// a message. Field names are recorded in specs/045-unified-health/deviations.md as assumptions to
// verify against a live Beszel.
import {
  type ContainerSample,
  type HostSample,
  type HostStatus,
  type MetricsSourceCapabilities,
  type MetricsSourcePort,
  PortError,
} from "@infra-plane/core";

export interface BeszelOptions {
  /** The source name from configuration. */
  readonly name: string;
  /** Origin of Beszel, for example "http://beszel.example.internal:8090". */
  readonly baseUrl: string;
  readonly identity: string;
  readonly password: string;
  /** Records per page. Default 200. */
  readonly pageSize?: number;
  /** False when the install does not record containers. Default true. */
  readonly containers?: boolean;
}

const DEFAULT_PAGE_SIZE = 200;
const MAX_PAGES = 50;
const CONCURRENCY = 8;
const AUTH_PATH = "/api/collections/users/auth-with-password";
const MIB = 1024 * 1024;

interface Reply {
  readonly status: number;
  readonly body: unknown;
}
interface PbList {
  readonly totalPages: number;
  readonly items: Record<string, unknown>[];
}

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(v, 100) : null;

/** PocketBase dates read "2026-12-11 10:00:00.123Z"; null when unparseable. */
const pbDate = (v: unknown): Date | null => {
  if (typeof v !== "string") return null;
  const d = new Date(v.includes("T") ? v : v.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? null : d;
};

const STATUS: Record<string, HostStatus> = { up: "up", down: "down", paused: "paused" };

export const createBeszelMetricsSource = (opts: BeszelOptions): MetricsSourcePort => {
  const base = new URL(opts.baseUrl);
  const prefix = base.pathname.replace(/\/+$/, "");
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE;
  const caps: { -readonly [K in keyof MetricsSourceCapabilities]: boolean } = {
    containers: opts.containers ?? true,
  };
  let token: string | null = null;

  const send = async (
    method: "GET" | "POST",
    path: string,
    query: Record<string, string | number>,
    body: unknown,
    deadline: Date,
    auth: string | null,
  ): Promise<Reply> => {
    const remaining = deadline.getTime() - Date.now();
    if (remaining <= 0) throw new PortError("Unreachable", `${opts.name} read past its deadline`);
    const url = new URL(`${prefix}${path}`, base.origin);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
    const headers: Record<string, string> = { Accept: "application/json" };
    if (auth) headers.Authorization = auth;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const timedOut = (err: unknown) =>
      err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(remaining),
      });
    } catch (err) {
      throw new PortError(
        "Unreachable",
        `${opts.name} unreachable: ${timedOut(err) ? "timed out" : "connection failed"}`,
      );
    }
    let parsed: unknown = null;
    try {
      parsed = await res.json();
    } catch (err) {
      if (timedOut(err)) throw new PortError("Unreachable", `${opts.name} unreachable: timed out`);
      // A non-JSON body is only a problem on a success status; the status decides first.
      if (res.status >= 200 && res.status < 300)
        throw new PortError("Invalid", `${opts.name} returned an unreadable response`);
    }
    return { status: res.status, body: parsed };
  };

  const signIn = async (deadline: Date): Promise<string> => {
    const r = await send(
      "POST",
      AUTH_PATH,
      {},
      { identity: opts.identity, password: opts.password },
      deadline,
      null,
    );
    if (r.status >= 500) throw new PortError("Unreachable", `${opts.name} answered ${r.status}`);
    // PocketBase answers 400 for a wrong identity or password.
    if (r.status === 400 || r.status === 401 || r.status === 403)
      throw new PortError("Forbidden", `${opts.name} refused the credential`);
    const t = (r.body as { token?: unknown } | null)?.token;
    if (r.status < 200 || r.status >= 300 || typeof t !== "string" || t === "")
      throw new PortError("Invalid", `${opts.name} sign-in returned an unexpected response`);
    token = t;
    return t;
  };

  /** One authenticated GET. A cached token that is refused gets one re-sign-in, then one retry. */
  const get = async (
    path: string,
    query: Record<string, string | number>,
    deadline: Date,
  ): Promise<Reply> => {
    let fresh = token === null;
    let t = token ?? (await signIn(deadline));
    let r = await send("GET", path, query, undefined, deadline, t);
    if ((r.status === 401 || r.status === 403) && !fresh) {
      token = null;
      t = await signIn(deadline);
      fresh = true;
      r = await send("GET", path, query, undefined, deadline, t);
    }
    if (r.status === 401 || r.status === 403)
      throw new PortError("Forbidden", `${opts.name} refused the credential`);
    if (r.status >= 500) throw new PortError("Unreachable", `${opts.name} answered ${r.status}`);
    return r;
  };

  const list = async (
    collection: string,
    query: Record<string, string | number>,
    deadline: Date,
    missing: PortError,
    paging: { perPage: number; onePage: boolean } = { perPage: pageSize, onePage: false },
  ): Promise<Record<string, unknown>[]> => {
    const out: Record<string, unknown>[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const r = await get(
        `/api/collections/${collection}/records`,
        { ...query, page, perPage: paging.perPage },
        deadline,
      );
      if (r.status === 404) throw missing;
      if (r.status < 200 || r.status >= 300)
        throw new PortError("Invalid", `${opts.name} answered ${r.status} for ${collection}`);
      const b = r.body as Partial<PbList> | null;
      if (!b || !Array.isArray(b.items))
        throw new PortError("Invalid", `${opts.name} returned an unexpected response shape`);
      out.push(...b.items);
      if (
        paging.onePage ||
        page >= (typeof b.totalPages === "number" ? b.totalPages : 1) ||
        b.items.length === 0
      )
        break;
    }
    return out;
  };

  const systems = async (deadline: Date) =>
    list(
      "systems",
      {},
      deadline,
      new PortError("Invalid", `${opts.name} has no systems collection (is this Beszel?)`),
    );

  const toHost = (r: Record<string, unknown>, now: Date): HostSample | null => {
    if (typeof r.id !== "string" || typeof r.name !== "string") return null;
    const info = (r.info && typeof r.info === "object" ? r.info : {}) as Record<string, unknown>;
    return {
      id: r.id,
      name: r.name,
      status: STATUS[typeof r.status === "string" ? r.status : ""] ?? "unknown",
      cpuPct: num(info.cpu),
      memPct: num(info.mp),
      diskPct: num(info.dp),
      at: pbDate(r.updated) ?? now,
    };
  };

  return {
    name: opts.name,
    kind: "beszel",
    capabilities: () => ({ ...caps }),

    async listHosts(deadline) {
      const now = new Date();
      return (await systems(deadline)).flatMap((r) => {
        const h = toHost(r, now);
        return h ? [h] : [];
      });
    },

    async listContainers(deadline) {
      if (!caps.containers)
        throw new PortError("Unsupported", `${opts.name} does not report containers`);
      const now = new Date();
      const hosts = (await systems(deadline)).flatMap((r) => {
        const h = toHost(r, now);
        return h ? [h] : [];
      });
      const out: ContainerSample[] = [];
      const missing = new PortError("Unsupported", `${opts.name} has no container stats`);
      try {
        for (let i = 0; i < hosts.length; i += CONCURRENCY) {
          const slice = hosts.slice(i, i + CONCURRENCY);
          const rows = await Promise.all(
            slice.map((h) =>
              list(
                "container_stats",
                { filter: `(system='${h.id}' && type='1m')`, sort: "-updated" },
                deadline,
                missing,
                { perPage: 1, onePage: true },
              ),
            ),
          );
          slice.forEach((h, k) => {
            // list() with perPage 1 walks pages; the first record is the newest.
            const latest = rows[k]?.[0];
            const stats = Array.isArray(latest?.stats)
              ? (latest.stats as Record<string, unknown>[])
              : [];
            const at = pbDate(latest?.updated) ?? h.at;
            for (const s of stats) {
              if (typeof s.n !== "string") continue;
              out.push({
                host: h.name,
                name: s.n,
                cpuPct: num(s.c),
                memBytes:
                  typeof s.m === "number" && Number.isFinite(s.m) && s.m >= 0
                    ? Math.round(s.m * MIB)
                    : null,
                at,
              });
            }
          });
        }
      } catch (err) {
        if (err === missing) caps.containers = false;
        throw err;
      }
      return out;
    },
  };
};
