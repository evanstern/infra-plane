// The `beszel` metrics-history adapter (ADR-0121, spec 130 R2): the CPU history of a host and of a
// container from Beszel's `system_stats` and `container_stats` collections, averaged to hours.
// Same credentials as the metrics source. Read-only.
//
// Beszel keeps one record type per resolution and expires each by age (verified against its source,
// internal/records, see specs/130-learned-baselines/research.md): `1m` for 1 hour, `10m` for 12
// hours, `20m` for 1 day, `120m` for 7 days and `480m` for 30 days. A record is the mean of the
// period that ends at its `created` time. Hours the finer types cover win over the coarser ones, so
// the last day is read from fine records and the older weeks from `120m` and `480m`.
import {
  type HistoryPoint,
  type HistorySignal,
  HOUR_MS,
  type MetricsHistoryPort,
  PortError,
} from "@infra-plane/core";
import { type BeszelOptions, createBeszelClient, num, pbDate } from "./client.js";

/** Record type, the width of the period it averages, and how long Beszel keeps it. */
const TIERS = [
  { type: "480m", widthMs: 480 * 60_000, keepMs: 30 * 24 * HOUR_MS },
  { type: "120m", widthMs: 120 * 60_000, keepMs: 7 * 24 * HOUR_MS },
  { type: "20m", widthMs: 20 * 60_000, keepMs: 24 * HOUR_MS },
  { type: "10m", widthMs: 10 * 60_000, keepMs: 12 * HOUR_MS },
  { type: "1m", widthMs: 60_000, keepMs: HOUR_MS },
] as const;

const HOST_KEY = /^host:(.+)$/;
const CONTAINER_KEY = /^container:([^/]+)\/(.+)$/;

/** PocketBase filter dates: `YYYY-MM-DD HH:MM:SS.mmmZ`. */
const pbFilterDate = (d: Date): string => d.toISOString().replace("T", " ");

export const createBeszelMetricsHistory = (opts: BeszelOptions): MetricsHistoryPort => {
  const client = createBeszelClient(opts);
  const clock = opts.clock ?? ((): Date => new Date());
  const covers = (key: string, signal: HistorySignal): boolean =>
    signal === "cpu" &&
    (HOST_KEY.test(key) || (CONTAINER_KEY.test(key) && opts.containers !== false));

  return {
    name: opts.name,
    kind: "beszel",
    covers,

    async series(key, signal, from, to, deadline) {
      if (!covers(key, signal)) {
        throw new PortError("Unsupported", `${opts.name} does not serve ${signal} for ${key}`);
      }
      if (deadline.getTime() <= clock().getTime()) {
        throw new PortError("Unreachable", `${opts.name} read past its deadline`);
      }
      const host = HOST_KEY.exec(key)?.[1] ?? CONTAINER_KEY.exec(key)?.[1] ?? "";
      const container = CONTAINER_KEY.exec(key)?.[2];
      const system = (await client.systems(deadline)).find((s) => s.name === host);
      if (!system || typeof system.id !== "string") {
        throw new PortError("NotFound", `${opts.name} has no host ${host}`);
      }
      const collection = container === undefined ? "system_stats" : "container_stats";
      const now = clock().getTime();
      // Hour start (ms) to its mean; tiers run coarse to fine, so a finer tier replaces a coarser one.
      const result = new Map<number, number>();
      for (const tier of TIERS) {
        // The reading windows overlap the tier's retention and the asked range.
        const lo = Math.max(from.getTime(), now - tier.keepMs);
        if (lo >= to.getTime()) continue;
        const rows = await client.list(
          collection,
          {
            filter: `(system='${system.id}' && type='${tier.type}' && created>='${pbFilterDate(new Date(lo))}' && created<'${pbFilterDate(new Date(to.getTime() + tier.widthMs))}')`,
            sort: "created",
          },
          deadline,
          new PortError("Invalid", `${opts.name} has no ${collection} collection`),
        );
        // Per hour: the covered span of the hour and the value times that span.
        const hours = new Map<number, { span: number; sum: number }>();
        for (const r of rows) {
          const created = pbDate(r.created);
          if (!created) continue;
          let value: number | null = null;
          if (container === undefined) {
            const stats = r.stats as { cpu?: unknown } | null;
            value = num(stats?.cpu);
          } else if (Array.isArray(r.stats)) {
            const c = (r.stats as Record<string, unknown>[]).find((x) => x.n === container);
            value = c ? num(c.c) : null;
          }
          if (value === null) continue;
          // The record is the mean of the period before `created`: spread it over those hours.
          const end = created.getTime();
          const start = end - tier.widthMs;
          for (let t = Math.floor(start / HOUR_MS) * HOUR_MS; t < end; t += HOUR_MS) {
            const span = Math.min(t + HOUR_MS, end) - Math.max(t, start);
            const cur = hours.get(t) ?? { span: 0, sum: 0 };
            cur.span += span;
            cur.sum += value * span;
            hours.set(t, cur);
          }
        }
        for (const [t, h] of hours) {
          // An hour a tier covers for less than half is left to the coarser tiers.
          if (t < from.getTime() || t >= to.getTime() || h.span < HOUR_MS / 2) continue;
          result.set(t, Math.round((h.sum / h.span) * 100) / 100);
        }
      }
      return [...result.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([t, value]): HistoryPoint => ({ hour: new Date(t), value }));
    },
  };
};
