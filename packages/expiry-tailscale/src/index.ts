// Tailscale expiry adapter (ADR-0044, spec 065 D2): reads `GET /api/v2/tailnet/{tailnet}/devices`
// with a read-only API key and maps every device with key expiry on to a `vpn-key` item (`expires`)
// and every device to a tunnel (`connectedToControl`, `lastSeen`). A device with
// `keyExpiryDisabled` has no item; its tunnel is still reported. Read-only: one GET, no write.
// The key is handed in once and goes only in the Authorization header; it is in no URL, no
// message and nothing this adapter returns. Headscale and WireGuard are later adapters on the
// same port.
import {
  type ExpiryCapabilities,
  type ExpiryItem,
  type ExpiryRead,
  type ExpirySourcePort,
  type ExpiryTunnel,
  PortError,
} from "@infra-plane/core";

export type FetchLike = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface TailscaleExpiryOptions {
  readonly name: string;
  /** The tailnet name, or "-" for the key's own tailnet. */
  readonly tailnet: string;
  /** A read-only API key. Never logged, never put in a URL or a message. */
  readonly apiKey: string;
  /** Default https://api.tailscale.com. */
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  /** The estate entity a device sits on, by its host name (a VM name matches exactly); else null. */
  readonly entityOf?: (hostname: string) => string | null;
  /** Injected in tests. Default: the global fetch. */
  readonly fetch?: FetchLike;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** Tailscale writes "0001-01-01T00:00:00Z" for "no time"; anything before 1971 is no time. */
const timeOf = (v: unknown): Date | null => {
  if (typeof v !== "string") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1971 ? null : d;
};

export const createTailscaleExpiry = (opts: TailscaleExpiryOptions): ExpirySourcePort => {
  if (opts.name === "") throw new PortError("Invalid", "an expiry source name is not empty");
  const base = (opts.baseUrl ?? "https://api.tailscale.com").replace(/\/+$/, "");
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const doFetch: FetchLike =
    opts.fetch ??
    ((url, init) => fetch(url, { headers: init.headers, signal: init.signal, redirect: "error" }));
  const caps: ExpiryCapabilities = { items: true, tunnels: true };

  return {
    name: opts.name,
    kind: "tailscale",
    capabilities: () => ({ ...caps }),
    async read(deadline): Promise<ExpiryRead> {
      const left = deadline.getTime() - Date.now();
      if (left <= 0) throw new PortError("Unreachable", `${opts.name} read past its deadline`);
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), Math.min(timeoutMs, left));
      let body: unknown;
      try {
        const res = await doFetch(
          `${base}/api/v2/tailnet/${encodeURIComponent(opts.tailnet)}/devices?fields=all`,
          {
            headers: { authorization: `Bearer ${opts.apiKey}`, accept: "application/json" },
            signal: ctl.signal,
          },
        );
        if (res.status === 401 || res.status === 403)
          throw new PortError("Forbidden", `${opts.name} refused the credential`);
        if (res.status === 404) throw new PortError("NotFound", `${opts.name}: no such tailnet`);
        if (!res.ok) throw new PortError("Unreachable", `${opts.name} answered ${res.status}`);
        body = await res.json().catch(() => {
          throw new PortError("Invalid", `${opts.name} sent a body that is not JSON`);
        });
      } catch (err) {
        if (err instanceof PortError) throw err;
        throw new PortError(
          "Unreachable",
          ctl.signal.aborted ? `${opts.name} timed out` : `${opts.name} cannot be reached`,
        );
      } finally {
        clearTimeout(timer);
      }
      if (!isRecord(body) || !Array.isArray(body.devices))
        throw new PortError("Invalid", `${opts.name} sent no device list`);

      const items: ExpiryItem[] = [];
      const tunnels: ExpiryTunnel[] = [];
      for (const d of body.devices as unknown[]) {
        if (!isRecord(d)) continue;
        const name = typeof d.name === "string" ? d.name : "";
        const hostname =
          typeof d.hostname === "string" && d.hostname !== ""
            ? d.hostname
            : (name.split(".")[0] ?? "");
        if (hostname === "") continue;
        const entity = opts.entityOf?.(hostname) ?? null;
        const expires = timeOf(d.expires);
        if (d.keyExpiryDisabled !== true && expires) {
          items.push({
            id: `${opts.name}:vpn-key:${hostname}`,
            kind: "vpn-key",
            subject: hostname,
            entity,
            notAfter: expires,
            detail: `Node key of device ${hostname} in tailnet ${opts.tailnet}`,
          });
        }
        tunnels.push({
          id: `${opts.name}:tunnel:${hostname}`,
          subject: hostname,
          entity,
          online: d.connectedToControl === true,
          lastSeen: timeOf(d.lastSeen),
        });
      }
      items.sort((a, b) => a.id.localeCompare(b.id));
      tunnels.sort((a, b) => a.id.localeCompare(b.id));
      return { items, tunnels, errors: [] };
    },
  };
};
