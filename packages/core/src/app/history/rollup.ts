// The `rollup` metrics-history adapter (ADR-0121, spec 130 R2): infra-plane's own hourly points,
// kept in the record store only for the subjects of configured learned detectors that no other
// instance covers. It is the fallback, so it covers every subject.
//
// Storage is a ring: one `history-point` record per subject, signal and slot, where the slot is
// the hour number modulo `retentionDays * 24`. A write over a slot replaces the hour a retention
// ago, so the table never grows past the ring and an old point is gone (and ignored by reads
// before that). `cpu` points are the mean of the readings `observe` was given inside the hour;
// `events:<kind>` points are counted from the Timeline when first asked for and then kept (the
// Timeline is already stored, so this only caches it).
import { isPortError, PortError } from "../../ports/errors.js";
import {
  type HistoryPoint,
  type HistorySignal,
  HOUR_MS,
  hourStart,
  isEventsSignal,
  type MetricsHistoryPort,
} from "../../ports/metrics-history.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";

export interface HistoryPointRecord extends StoredRecord {
  readonly subject: string;
  readonly signal: string;
  readonly slot: number;
  /** Start of the hour, ISO. */
  readonly hour: string;
  readonly sum: number;
  readonly n: number;
  /** The point: the mean for cpu, the count for events. */
  readonly value: number;
}

/** Timeline events of a kind for an entity inside a window; null when a source could not be read. */
export type EventTimesReader = (
  kind: string,
  entity: string,
  from: Date,
  to: Date,
) => Promise<readonly Date[] | null>;

export interface RollupHistoryOptions {
  /** The instance name from configuration. */
  readonly name: string;
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** Days of points kept; 1 to 400. Default 42. */
  readonly retentionDays?: number;
  /** Counts `events:<kind>` points from the Timeline; without it events are Unsupported. */
  readonly events?: EventTimesReader;
}

export interface RollupHistory extends MetricsHistoryPort {
  /** Adds the subjects of a learned detector to those the rollup records. */
  watch(subjectKey: string, signal: HistorySignal): void;
  /** One reading of a watched subject (null: none); an unwatched subject is ignored. */
  observe(subjectKey: string, signal: HistorySignal, at: Date, value: number | null): Promise<void>;
  readonly retentionDays: number;
}

export const DEFAULT_ROLLUP_DAYS = 42;
const PAGE = 500;
const MAX_PAGES = 20;
/** A partial hour is written at most this often, so a restart loses at most this much of it. */
const PARTIAL_FLUSH_MS = 10 * 60_000;
const EVENTS_MAX_HOURS = 24 * 90;

const idOf = (subject: string, signal: string, slot: number): string =>
  `urn:infra-plane:history-point:${encodeURIComponent(subject)}:${encodeURIComponent(signal)}:${slot}`;

export const createRollupHistory = (opts: RollupHistoryOptions): RollupHistory => {
  const { store, clock } = opts;
  const retentionDays = Math.max(
    1,
    Math.min(400, Math.floor(opts.retentionDays ?? DEFAULT_ROLLUP_DAYS)),
  );
  const ring = retentionDays * 24;
  const watched = new Set<string>();
  const acc = new Map<
    string,
    { hour: number; sum: number; n: number; flushedAt: number; dirty: boolean }
  >();
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <R>(fn: () => Promise<R>): Promise<R> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };

  const slotOf = (hourMs: number): number => Math.floor(hourMs / HOUR_MS) % ring;

  const write = async (
    subject: string,
    signal: string,
    hourMs: number,
    sum: number,
    n: number,
    value: number,
  ): Promise<void> => {
    const slot = slotOf(hourMs);
    const id = idOf(subject, signal, slot);
    const make = (version: number, createdAt: Date): HistoryPointRecord => ({
      id,
      version,
      createdAt,
      subject,
      signal,
      slot,
      hour: new Date(hourMs).toISOString(),
      sum,
      n,
      value,
    });
    for (let attempt = 0; attempt < 3; attempt++) {
      const cur = await store.get<HistoryPointRecord>("history-point", id);
      try {
        if (cur)
          await store.compareAndSet(
            "history-point",
            id,
            cur.version,
            make(cur.version + 1, cur.createdAt),
          );
        else await store.put("history-point", make(1, clock()));
        return;
      } catch (e) {
        if (!isPortError(e, "Exists") && !isPortError(e, "VersionConflict")) throw e;
      }
    }
  };

  const stored = async (subject: string, signal: string): Promise<HistoryPointRecord[]> => {
    const out: HistoryPointRecord[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.query<HistoryPointRecord>(
        "history-point",
        { where: { subject, signal } },
        { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
      );
      out.push(...res.items);
      if (res.nextCursor === null) break;
      cursor = res.nextCursor;
    }
    return out;
  };

  const flush = async (key: string, subject: string, signal: string): Promise<void> => {
    const a = acc.get(key);
    if (!a?.dirty || a.n === 0) return;
    a.dirty = false;
    a.flushedAt = clock().getTime();
    await write(subject, signal, a.hour, a.sum, a.n, Math.round((a.sum / a.n) * 100) / 100);
  };

  const countEvents = async (
    subject: string,
    signal: `events:${string}`,
    from: Date,
    to: Date,
    have: ReadonlySet<number>,
  ): Promise<void> => {
    if (!opts.events) return;
    const kind = signal.slice("events:".length);
    const lastFull = hourStart(clock()).getTime();
    const missing: number[] = [];
    const earliest = lastFull - retentionDays * 24 * HOUR_MS;
    for (let t = hourStart(from).getTime(); t < to.getTime() && t < lastFull; t += HOUR_MS) {
      if (t >= earliest && !have.has(t)) missing.push(t);
    }
    if (missing.length === 0 || missing.length > EVENTS_MAX_HOURS) return;
    const first = missing[0] as number;
    const last = (missing[missing.length - 1] as number) + HOUR_MS;
    const times = await opts.events(kind, subject, new Date(first), new Date(last));
    if (times === null) {
      throw new PortError("Unreachable", `${opts.name} could not read the Timeline`);
    }
    const counts = new Map<number, number>();
    for (const t of times) {
      const h = Math.floor(t.getTime() / HOUR_MS) * HOUR_MS;
      counts.set(h, (counts.get(h) ?? 0) + 1);
    }
    for (const t of missing) {
      const c = counts.get(t) ?? 0;
      await write(subject, signal, t, c, 1, c);
    }
  };

  return {
    name: opts.name,
    kind: "rollup",
    retentionDays,
    // The fallback serves every subject; events need the Timeline reader.
    covers: (_key, signal) => !isEventsSignal(signal) || opts.events !== undefined,

    watch(key, signal) {
      watched.add(`${key}|${signal}`);
    },

    observe(key, signal, at, value) {
      if (!watched.has(`${key}|${signal}`) || value === null || !Number.isFinite(value)) {
        return Promise.resolve();
      }
      return serial(async () => {
        const accKey = `${key}|${signal}`;
        const hourMs = hourStart(at).getTime();
        let a = acc.get(accKey);
        if (a && a.hour !== hourMs) {
          await flush(accKey, key, signal);
          a = undefined;
        }
        if (!a) {
          // Continue the hour from a restart: the stored slot holds what was flushed.
          const rec = await store.get<HistoryPointRecord>(
            "history-point",
            idOf(key, signal, slotOf(hourMs)),
          );
          const same = rec && Date.parse(rec.hour) === hourMs;
          a = {
            hour: hourMs,
            sum: same ? rec.sum : 0,
            n: same ? rec.n : 0,
            flushedAt: 0,
            dirty: false,
          };
          acc.set(accKey, a);
        }
        a.sum += value;
        a.n += 1;
        a.dirty = true;
        if (a.flushedAt === 0 || clock().getTime() - a.flushedAt >= PARTIAL_FLUSH_MS) {
          await flush(accKey, key, signal);
        }
      });
    },

    async series(key, signal, from, to, deadline) {
      if (deadline.getTime() <= clock().getTime()) {
        throw new PortError("Unreachable", `${opts.name} read past its deadline`);
      }
      if (isEventsSignal(signal) && !opts.events) {
        throw new PortError(
          "Unsupported",
          `${opts.name} cannot count ${signal} without a Timeline`,
        );
      }
      const earliest = clock().getTime() - retentionDays * 24 * HOUR_MS;
      const read = async (): Promise<HistoryPoint[]> => {
        const recs = await stored(key, signal);
        const byHour = new Map<number, number>();
        for (const r of recs) {
          const t = Date.parse(r.hour);
          if (t >= from.getTime() && t < to.getTime() && t >= earliest) byHour.set(t, r.value);
        }
        return [...byHour.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([t, value]) => ({ hour: new Date(t), value }));
      };
      try {
        if (isEventsSignal(signal)) {
          const have = new Set((await read()).map((p) => p.hour.getTime()));
          await countEvents(key, signal, from, to, have);
        }
        return await read();
      } catch (err) {
        if (isPortError(err)) throw err;
        throw new PortError("Unreachable", `${opts.name} could not be read`);
      }
    },
  };
};
