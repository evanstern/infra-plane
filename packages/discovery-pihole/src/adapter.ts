// The Pi-hole DHCP discovery adapter (spec 129 R2, ADR-0120): reads `GET /api/dhcp/leases` of the
// Pi-hole v6 API. Session auth as the DNS adapter does it: POST /api/auth with the app password gives a
// sid, sent as X-FTL-SID, and the session is closed after each read. The password is named by an
// environment variable, read at call time, sent only in the auth request body, and never put in a
// message, log or return value. Errors are PortErrors with fixed messages.
import { type DiscoveryPort, normalizeMac, PortError, type Sighting } from "@infra-plane/core";

export interface PiholeDiscoveryOptions {
  readonly instance: string;
  /** The base URL, for example `http://pihole.example.internal`. */
  readonly url: string;
  /** The name of the environment variable that holds the app password. */
  readonly passwordEnv: string;
  /** Injected for tests, and for a CA file or insecure TLS the wiring turns into a fetch. */
  readonly fetch?: typeof fetch;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly clock?: () => Date;
}

interface Lease {
  readonly hwaddr?: unknown;
  readonly ip?: unknown;
  readonly name?: unknown;
}

const MESSAGES = {
  unreachable: "the Pi-hole could not be reached",
  auth: "the Pi-hole refused the credential",
  timeout: "the Pi-hole read did not finish before its deadline",
  unparseable: "the Pi-hole answered in a form this adapter cannot read",
} as const;

export const createPiholeDiscovery = (opts: PiholeDiscoveryOptions): DiscoveryPort => {
  const base = opts.url.replace(/\/+$/, "");
  const doFetch = opts.fetch ?? fetch;
  const env = opts.env ?? process.env;
  const clock = opts.clock ?? (() => new Date());

  const call = async (
    method: string,
    path: string,
    deadline: Date,
    init: { sid?: string; json?: unknown } = {},
  ): Promise<{ status: number; body: unknown }> => {
    const ms = deadline.getTime() - Date.now();
    if (ms <= 0) throw new PortError("Unreachable", MESSAGES.timeout);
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
      throw new PortError(
        "Unreachable",
        name === "TimeoutError" || name === "AbortError" ? MESSAGES.timeout : MESSAGES.unreachable,
      );
    }
    const text = await res.text().catch(() => "");
    let body: unknown = null;
    if (text !== "") {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    return { status: res.status, body };
  };

  const refuse = (status: number): PortError | null => {
    if (status >= 200 && status < 300) return null;
    if (status === 401 || status === 403) return new PortError("Forbidden", MESSAGES.auth);
    return new PortError("Unreachable", MESSAGES.unreachable);
  };

  return {
    instance: opts.instance,
    kind: "pihole-dhcp",
    known: false,
    capabilities: () => ({ passive: true, scan: false }),

    async observe(deadline): Promise<Sighting[]> {
      if (deadline.getTime() <= Date.now()) throw new PortError("Unreachable", MESSAGES.timeout);
      const password = env[opts.passwordEnv];
      if (!password) throw new PortError("Forbidden", MESSAGES.auth);
      const auth = await call("POST", "/api/auth", deadline, { json: { password } });
      const failure = refuse(auth.status);
      if (failure) throw failure;
      const sid = (auth.body as { session?: { valid?: unknown; sid?: unknown } } | null)?.session;
      if (!sid || sid.valid !== true || typeof sid.sid !== "string" || sid.sid === "") {
        throw new PortError("Unreachable", MESSAGES.unparseable);
      }
      try {
        const res = await call("GET", "/api/dhcp/leases", deadline, { sid: sid.sid });
        const bad = refuse(res.status);
        if (bad) throw bad;
        const leases = (res.body as { leases?: unknown } | null)?.leases;
        if (!Array.isArray(leases)) throw new PortError("Unreachable", MESSAGES.unparseable);
        const at = clock();
        const out: Sighting[] = [];
        for (const l of leases as Lease[]) {
          const mac = typeof l.hwaddr === "string" ? normalizeMac(l.hwaddr) : null;
          const ip = typeof l.ip === "string" && l.ip !== "" ? l.ip : null;
          if (mac === null && ip === null) continue;
          const name =
            typeof l.name === "string" && l.name !== "" && l.name !== "*" ? l.name : null;
          out.push({ mac, ip, hostname: name, vendor: null, seenAt: at, source: opts.instance });
        }
        return out;
      } finally {
        await call("DELETE", "/api/auth", new Date(Date.now() + 2000), { sid: sid.sid }).catch(
          () => undefined,
        );
      }
    },

    async scan() {
      throw new PortError("Unsupported", "the Pi-hole adapter does not scan");
    },
  };
};
