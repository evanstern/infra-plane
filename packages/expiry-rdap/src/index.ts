// RDAP expiry adapter (ADR-0044, spec 065 D2): reads a domain's `expiration` event over RDAP (HTTPS
// JSON). The registry's RDAP base is found through the IANA bootstrap file (RFC 9224) unless a
// domain names its own `rdapUrl`. No WHOIS. Read-only: every call is a GET. A registry that has no
// RDAP base is reported as unsupported, an unknown domain as not-found. No message holds a URL.
import {
  type ExpiryCapabilities,
  type ExpiryItem,
  type ExpiryRead,
  type ExpirySourcePort,
  type ExpirySubjectError,
  PortError,
} from "@infra-plane/core";

export interface RdapDomain {
  readonly domain: string;
  readonly entity?: string | null | undefined;
  /** Overrides the registry's base from the bootstrap file. */
  readonly rdapUrl?: string | undefined;
}

export type FetchLike = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface RdapExpiryOptions {
  readonly name: string;
  readonly domains: readonly RdapDomain[];
  /** The IANA bootstrap file. Default https://data.iana.org/rdap/dns.json. */
  readonly bootstrapUrl?: string;
  /** Per-request timeout. Default 10 000 ms. */
  readonly timeoutMs?: number;
  /** Injected in tests. Default: the global fetch. */
  readonly fetch?: FetchLike;
}

type Word = ExpirySubjectError["word"];

class RdapFailure extends Error {
  constructor(readonly word: Word) {
    super(word);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** The RDAP base for a domain's top-level domain, from a bootstrap file's `services`. */
export const baseFromBootstrap = (bootstrap: unknown, domain: string): string | null => {
  if (!isRecord(bootstrap) || !Array.isArray(bootstrap.services)) return null;
  const tld = domain.toLowerCase().split(".").pop() ?? "";
  for (const svc of bootstrap.services as unknown[]) {
    if (!Array.isArray(svc) || !Array.isArray(svc[0]) || !Array.isArray(svc[1])) continue;
    if ((svc[0] as unknown[]).some((t) => typeof t === "string" && t.toLowerCase() === tld)) {
      const urls = (svc[1] as unknown[]).filter((u): u is string => typeof u === "string");
      return urls.find((u) => u.startsWith("https://")) ?? urls[0] ?? null;
    }
  }
  return null;
};

/** The expiration event of an RDAP domain object, or null. */
export const expirationOf = (body: unknown): Date | null => {
  if (!isRecord(body) || !Array.isArray(body.events)) return null;
  for (const e of body.events as unknown[]) {
    if (isRecord(e) && e.eventAction === "expiration" && typeof e.eventDate === "string") {
      const d = new Date(e.eventDate);
      if (!Number.isNaN(d.getTime())) return d;
    }
  }
  return null;
};

export const createRdapExpiry = (opts: RdapExpiryOptions): ExpirySourcePort => {
  if (opts.name === "") throw new PortError("Invalid", "an expiry source name is not empty");
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const bootstrapUrl = opts.bootstrapUrl ?? "https://data.iana.org/rdap/dns.json";
  const doFetch: FetchLike =
    opts.fetch ??
    ((url, init) => fetch(url, { headers: init.headers, signal: init.signal, redirect: "follow" }));
  const caps: ExpiryCapabilities = { items: true, tunnels: false };

  const getJson = async (url: string, limitMs: number): Promise<unknown> => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), limitMs);
    try {
      const res = await doFetch(url, {
        headers: { accept: "application/rdap+json, application/json" },
        signal: ctl.signal,
      });
      if (res.status === 404) throw new RdapFailure("not-found");
      if (res.status === 401 || res.status === 403) throw new RdapFailure("forbidden");
      if (!res.ok) throw new RdapFailure("unreachable");
      try {
        return await res.json();
      } catch {
        throw new RdapFailure("invalid");
      }
    } catch (err) {
      if (err instanceof RdapFailure) throw err;
      throw new RdapFailure(ctl.signal.aborted ? "timeout" : "unreachable");
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    name: opts.name,
    kind: "rdap",
    capabilities: () => ({ ...caps }),
    async read(deadline): Promise<ExpiryRead> {
      if (deadline.getTime() <= Date.now())
        throw new PortError("Unreachable", `${opts.name} read past its deadline`);
      const limit = () => Math.max(1, Math.min(timeoutMs, deadline.getTime() - Date.now()));
      const items: ExpiryItem[] = [];
      const errors: ExpirySubjectError[] = [];
      // The bootstrap file is read once per read, and only when a domain needs it.
      let bootstrap: Promise<unknown> | null = null;
      for (const d of opts.domains) {
        const id = `${opts.name}:domain:${d.domain}`;
        try {
          let base = d.rdapUrl ?? null;
          if (base === null) {
            bootstrap ??= getJson(bootstrapUrl, limit());
            let file: unknown;
            try {
              file = await bootstrap;
            } catch (err) {
              // The bootstrap file failing fails this domain with its word, and the next one retries.
              bootstrap = null;
              throw err;
            }
            base = baseFromBootstrap(file, d.domain);
            if (base === null) throw new RdapFailure("unsupported");
          }
          const url = `${base.replace(/\/+$/, "")}/domain/${encodeURIComponent(d.domain.toLowerCase())}`;
          const body = await getJson(url, limit());
          const notAfter = expirationOf(body);
          if (!notAfter) throw new RdapFailure("invalid");
          items.push({
            id,
            kind: "domain",
            subject: d.domain,
            entity: d.entity ?? null,
            notAfter,
            detail: "Registration expiration, read from the registry over RDAP",
          });
        } catch (err) {
          errors.push({ id, word: err instanceof RdapFailure ? err.word : "unreachable" });
        }
      }
      return { items, tunnels: [], errors };
    },
  };
};
