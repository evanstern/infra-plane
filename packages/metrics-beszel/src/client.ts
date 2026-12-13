// A small PocketBase client for Beszel (ADR-0027, spec 045, spec 130): sign-in with an identity and
// password, cached token with one re-sign-in, paged reads. Read-only: the only POST is the sign-in.
// Every failure leaves as a PortError; the identity, password and token never appear in a message.
import { PortError } from "@infra-plane/core";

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
  /** Injected time for the deadline check (spec 130). Default: the system clock. */
  readonly clock?: () => Date;
}

const DEFAULT_PAGE_SIZE = 200;
const MAX_PAGES = 50;
const AUTH_PATH = "/api/collections/users/auth-with-password";

interface Reply {
  readonly status: number;
  readonly body: unknown;
}
interface PbList {
  readonly totalPages: number;
  readonly items: Record<string, unknown>[];
}

export const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(v, 100) : null;

/** PocketBase dates read "2026-12-11 10:00:00.123Z"; null when unparseable. */
export const pbDate = (v: unknown): Date | null => {
  if (typeof v !== "string") return null;
  const d = new Date(v.includes("T") ? v : v.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? null : d;
};

export interface BeszelClient {
  readonly name: string;
  list(
    collection: string,
    query: Record<string, string | number>,
    deadline: Date,
    missing: PortError,
    paging?: { perPage: number; onePage: boolean },
  ): Promise<Record<string, unknown>[]>;
  systems(deadline: Date): Promise<Record<string, unknown>[]>;
}

export const createBeszelClient = (opts: BeszelOptions): BeszelClient => {
  const base = new URL(opts.baseUrl);
  const prefix = base.pathname.replace(/\/+$/, "");
  const pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE;
  let token: string | null = null;

  const send = async (
    method: "GET" | "POST",
    path: string,
    query: Record<string, string | number>,
    body: unknown,
    deadline: Date,
    auth: string | null,
  ): Promise<Reply> => {
    const remaining = deadline.getTime() - (opts.clock?.() ?? new Date()).getTime();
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

  return { name: opts.name, list, systems };
};
