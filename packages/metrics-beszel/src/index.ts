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
import { type BeszelOptions, createBeszelClient, num, pbDate } from "./client.js";

export type { BeszelOptions } from "./client.js";
export { createBeszelMetricsHistory } from "./history.js";

const CONCURRENCY = 8;
const MIB = 1024 * 1024;
const STATUS: Record<string, HostStatus> = { up: "up", down: "down", paused: "paused" };

export const createBeszelMetricsSource = (opts: BeszelOptions): MetricsSourcePort => {
  const client = createBeszelClient(opts);
  const { list, systems } = client;
  const caps: { -readonly [K in keyof MetricsSourceCapabilities]: boolean } = {
    containers: opts.containers ?? true,
  };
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
