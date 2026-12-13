// Which metrics-history instance serves a subject, and the hourly cache in front of it (ADR-0121,
// spec 130 R3 and R4). The first configured instance whose `covers` is true serves it, in the
// order `hypervisor`, `beszel`, other kinds, `fake`, and the `rollup` last as the fallback; within
// a kind, in configuration order. A series is read at most once an hour per subject and window, so
// a source sees one read an hour per learned detector however often the detector service runs.
import { redactSecrets } from "../../domain/redact.js";
import { isPortError } from "../../ports/errors.js";
import {
  type HistoryPoint,
  type HistorySignal,
  hourStart,
  type MetricsHistoryPort,
} from "../../ports/metrics-history.js";

/** What a read gave: the hourly points and who served them, or why it could not. */
export type HistoryRead =
  | { readonly ok: true; readonly source: string; readonly points: readonly HistoryPoint[] }
  | { readonly ok: false; readonly source: string | null; readonly reason: string };

export interface HistoryRouter {
  /** The instance that serves the subject, or null when none does. */
  choose(subjectKey: string, signal: HistorySignal): MetricsHistoryPort | null;
  /** Reads the window through the chosen instance, cached for the clock's hour. */
  read(subjectKey: string, signal: HistorySignal, from: Date, to: Date): Promise<HistoryRead>;
  /** Forgets every cached read, so the next read goes to the source (demo controls, tests). */
  invalidate(): void;
  readonly instances: readonly MetricsHistoryPort[];
}

export interface HistoryRouterOptions {
  readonly instances: readonly MetricsHistoryPort[];
  readonly clock: () => Date;
  /** Time one read may take. Default 15 000 ms. */
  readonly readTimeoutMs?: number;
}

const RANK: Readonly<Record<string, number>> = { hypervisor: 0, beszel: 1, fake: 8, rollup: 9 };
const rankOf = (i: MetricsHistoryPort): number => RANK[i.kind] ?? 5;

/** A failed read is remembered this long, so a down source is not hammered by every evaluation. */
const FAILURE_MS = 5 * 60_000;

export const createHistoryRouter = (opts: HistoryRouterOptions): HistoryRouter => {
  const ordered = [...opts.instances]
    .map((i, at) => ({ i, at }))
    .sort((a, b) => rankOf(a.i) - rankOf(b.i) || a.at - b.at)
    .map((x) => x.i);
  const timeoutMs = opts.readTimeoutMs ?? 15_000;
  const cache = new Map<
    string,
    { readonly hour: number; readonly at: number; read: HistoryRead }
  >();

  const choose = (key: string, signal: HistorySignal): MetricsHistoryPort | null =>
    ordered.find((i) => i.covers(key, signal)) ?? null;

  return {
    instances: ordered,
    choose,
    invalidate: () => cache.clear(),
    async read(key, signal, from, to) {
      const source = choose(key, signal);
      if (!source) {
        return { ok: false, source: null, reason: `No history source covers ${key}` };
      }
      const now = opts.clock();
      const hour = hourStart(now).getTime();
      for (const [k, v] of cache) if (v.hour !== hour) cache.delete(k);
      const ck = `${key}|${signal}|${from.getTime()}|${to.getTime()}`;
      const hit = cache.get(ck);
      if (hit && hit.hour === hour && (hit.read.ok || now.getTime() - hit.at < FAILURE_MS)) {
        return hit.read;
      }
      let read: HistoryRead;
      try {
        const points = await source.series(
          key,
          signal,
          from,
          to,
          new Date(now.getTime() + timeoutMs),
        );
        read = { ok: true, source: source.name, points };
      } catch (e) {
        const why = isPortError(e)
          ? `${e.code}: ${redactSecrets(e.message).slice(0, 160)}`
          : "could not be read";
        read = { ok: false, source: source.name, reason: `${source.name} ${why}` };
      }
      cache.set(ck, { hour, at: now.getTime(), read });
      return read;
    },
  };
};
