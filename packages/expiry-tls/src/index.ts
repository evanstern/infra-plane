// TLS expiry adapter (ADR-0044, spec 065 D2): connects to each configured host:port with SNI set
// to the host, reads the certificate chain the server presents and reports the soonest `notAfter`
// in it, naming the certificate that expires first. It never sends a request body: the connection
// is closed as soon as the handshake has given the chain. It does not judge trust (an expired or
// untrusted certificate is exactly what it exists to read), and it never touches private key
// material: only public certificate fields are read.
import { isIP } from "node:net";
import {
  connect,
  type DetailedPeerCertificate,
  type PeerCertificate,
  type TLSSocket,
} from "node:tls";
import {
  type ExpiryCapabilities,
  type ExpiryItem,
  type ExpiryRead,
  type ExpirySourcePort,
  type ExpirySubjectError,
  PortError,
} from "@infra-plane/core";

export interface TlsTarget {
  readonly host: string;
  readonly port?: number;
  /** The estate entity the certificate serves, for example `vm:9001` or `service:wiki`. */
  readonly entity?: string | null | undefined;
}

export interface TlsExpiryOptions {
  /** The instance name from configuration. */
  readonly name: string;
  readonly targets: readonly TlsTarget[];
  /** Per-probe timeout. Default 5000 ms. */
  readonly timeoutMs?: number;
  /** Targets found by discovery, read at every `read`. Optional. */
  readonly extraTargets?: () => readonly TlsTarget[];
  /** Resolves a host to an address; tests use it to point a name at a local server. */
  readonly lookup?: (host: string) => string;
  /** Probes at once. Default 8. */
  readonly parallel?: number;
}

type Word = ExpirySubjectError["word"];

interface Link {
  readonly name: string;
  readonly notAfter: Date;
}

const cn = (v: PeerCertificate["subject"] | undefined): string => {
  const c = v?.CN;
  return Array.isArray(c) ? (c[0] ?? "") : (c ?? "");
};

const chainOf = (leaf: DetailedPeerCertificate): { leaf: Link; soonest: Link; issuer: string } => {
  const links: Link[] = [];
  const seen = new Set<unknown>();
  let cur: DetailedPeerCertificate | undefined = leaf;
  while (cur && !seen.has(cur) && cur.valid_to) {
    seen.add(cur);
    links.push({ name: cn(cur.subject) || "(no common name)", notAfter: new Date(cur.valid_to) });
    const next: DetailedPeerCertificate | undefined = cur.issuerCertificate;
    if (!next || next === cur) break;
    cur = next;
  }
  const first = links[0] as Link;
  let soonest = first;
  for (const l of links) if (l.notAfter.getTime() < soonest.notAfter.getTime()) soonest = l;
  return { leaf: first, soonest, issuer: cn(leaf.issuer) };
};

const wordOf = (err: unknown): Word => {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "ETIMEDOUT" || (err instanceof Error && err.message === "timeout")) return "timeout";
  if (typeof code === "string" && (code.startsWith("ERR_SSL") || code.startsWith("ERR_TLS")))
    return "invalid";
  return "unreachable";
};

export const createTlsExpiry = (opts: TlsExpiryOptions): ExpirySourcePort => {
  if (opts.name === "") throw new PortError("Invalid", "an expiry source name is not empty");
  const timeoutMs = opts.timeoutMs ?? 5000;
  const parallel = opts.parallel ?? 8;
  const caps: ExpiryCapabilities = { items: true, tunnels: false };

  const probe = (t: TlsTarget, limitMs: number): Promise<ExpiryItem> =>
    new Promise((resolve, reject) => {
      const port = t.port ?? 443;
      const host = opts.lookup ? opts.lookup(t.host) : t.host;
      let done = false;
      let socket: TLSSocket | null = null;
      const finish = (fn: () => void): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        socket?.destroy();
        fn();
      };
      const timer = setTimeout(() => finish(() => reject(new Error("timeout"))), limitMs);
      try {
        socket = connect({
          host,
          port,
          // An address has no SNI; a name does.
          ...(isIP(t.host) === 0 ? { servername: t.host } : {}),
          rejectUnauthorized: false,
        });
      } catch (err) {
        finish(() => reject(err));
        return;
      }
      socket.once("error", (err) => finish(() => reject(err)));
      socket.once("secureConnect", () => {
        // Read the chain before the socket is closed: a destroyed socket has none.
        let outcome: { item: ExpiryItem } | { err: unknown };
        try {
          const peer = (socket as TLSSocket).getPeerCertificate(true);
          if (!peer?.valid_to) {
            outcome = { err: new PortError("Invalid", "the server presented no certificate") };
          } else {
            const { leaf, soonest, issuer } = chainOf(peer);
            const detail =
              soonest === leaf
                ? `CN=${leaf.name}, issued by ${issuer || "unknown"}`
                : `CN=${leaf.name}; the chain's ${soonest.name} certificate expires first`;
            outcome = {
              item: {
                id: `${opts.name}:certificate:${t.host}:${port}`,
                kind: "certificate",
                subject: `${t.host}:${port}`,
                entity: t.entity ?? null,
                notAfter: soonest.notAfter,
                detail,
              },
            };
          }
        } catch (err) {
          outcome = { err };
        }
        finish(() => ("item" in outcome ? resolve(outcome.item) : reject(outcome.err)));
      });
    });

  return {
    name: opts.name,
    kind: "tls",
    capabilities: () => ({ ...caps }),
    async read(deadline): Promise<ExpiryRead> {
      const left = deadline.getTime() - Date.now();
      if (left <= 0) throw new PortError("Unreachable", `${opts.name} read past its deadline`);
      const targets = [...opts.targets, ...(opts.extraTargets?.() ?? [])];
      const items: ExpiryItem[] = [];
      const errors: ExpirySubjectError[] = [];
      let next = 0;
      const worker = async (): Promise<void> => {
        while (next < targets.length) {
          const t = targets[next++] as TlsTarget;
          const limit = Math.max(1, Math.min(timeoutMs, deadline.getTime() - Date.now()));
          try {
            items.push(await probe(t, limit));
          } catch (err) {
            errors.push({
              id: `${opts.name}:certificate:${t.host}:${t.port ?? 443}`,
              word: err instanceof PortError ? "invalid" : wordOf(err),
            });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(parallel, targets.length) }, worker));
      items.sort((a, b) => a.id.localeCompare(b.id));
      return { items, tunnels: [], errors };
    },
  };
};
