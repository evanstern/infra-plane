// Capacity samples (spec 060, research R5): one `capacity-sample` record per subject per interval,
// written under a deterministic id (subject plus time bucket) so a restart inside an interval does
// not write twice. The loop has an injectable clock and timers, as the health poll does. Retention
// is advisory: the record store has no delete, so nothing is pruned (deviation D9).

import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import type { SamplePoint } from "./forecast.js";

/** What the loop writes. `at` is the read time as an ISO string; `createdAt` is the same time. */
export interface CapacitySampleRecord extends StoredRecord {
  readonly id: string;
  readonly version: number;
  readonly createdAt: Date;
  /** A share key, `volume:<instance>/<id>` or `vm:<id>/disk`. */
  readonly subject: string;
  readonly usedBytes: number;
  readonly totalBytes: number;
  readonly at: string;
}

/** One subject's use and size now; either may be unknown, and then no sample is written. */
export interface SubjectReading {
  readonly subject: string;
  readonly usedBytes: number | null;
  readonly totalBytes: number | null;
}

/** `urn:infra-plane:capacity-sample:<subject>:<bucket start in epoch ms>`. */
export const sampleId = (subject: string, at: Date, everyMs: number): string => {
  const bucket = Math.floor(at.getTime() / everyMs) * everyMs;
  return `urn:infra-plane:capacity-sample:${encodeURIComponent(subject)}:${bucket}`;
};

/**
 * The VM disk readings (`vm:<id>/disk`): the size is the hypervisor's configured disk, the use is
 * the metrics source's disk percent of the VM's host. A VM missing either half gives no reading.
 */
export const vmDiskReadings = (
  vms: readonly {
    readonly ref: { readonly vmid: number };
    readonly disk: { readonly max: number };
  }[],
  metrics: readonly { readonly entity: string | null; readonly diskPct: number | null }[],
): SubjectReading[] => {
  const out: SubjectReading[] = [];
  for (const vm of vms) {
    const pct = metrics.find((m) => m.entity === `vm:${vm.ref.vmid}`)?.diskPct;
    if (pct === null || pct === undefined || !(vm.disk.max > 0)) continue;
    out.push({
      subject: `vm:${vm.ref.vmid}/disk`,
      usedBytes: Math.round((vm.disk.max * pct) / 100),
      totalBytes: vm.disk.max,
    });
  }
  return out;
};

const PAGE = 500;
const MAX_PAGES = 200;

/** The samples of one subject between `from` and `to`, oldest first. */
export const capacityHistory = async (
  store: RecordStorePort,
  subject: string,
  range: { readonly from: Date; readonly to: Date },
): Promise<SamplePoint[]> => {
  const out: SamplePoint[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await store.query<CapacitySampleRecord>(
      "capacity-sample",
      { from: range.from, to: range.to, where: { subject } },
      { limit: PAGE, ...(cursor !== undefined ? { cursor } : {}) },
    );
    for (const r of res.items) {
      out.push({ at: new Date(r.at), usedBytes: r.usedBytes, totalBytes: r.totalBytes });
    }
    if (res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
};

export interface SamplingLoopOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** The sampling interval, ms. */
  readonly everyMs: number;
  /** What to sample now; may throw, and then this round writes nothing. */
  readonly readings: () => readonly SubjectReading[] | Promise<readonly SubjectReading[]>;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

export interface SamplingLoop {
  /** Samples now and then every interval. Idempotent. */
  start(): void;
  stop(): void;
  /** Writes the samples of this interval that are not written yet; resolves to how many. */
  sampleNow(): Promise<number>;
  /** Resolves when a round in flight has finished. */
  idle(): Promise<void>;
}

export const createSamplingLoop = (opts: SamplingLoopOptions): SamplingLoop => {
  const setTimer =
    opts.setTimer ??
    ((fn, ms) => {
      const handle = setTimeout(fn, ms);
      handle.unref();
      return handle;
    });
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));
  let running = false;
  let timer: unknown = null;
  let inflight: Promise<number> | null = null;

  const write = async (): Promise<number> => {
    const now = opts.clock();
    let readings: readonly SubjectReading[];
    try {
      readings = await opts.readings();
    } catch {
      return 0; // the source is down; the next interval tries again
    }
    let written = 0;
    for (const r of readings) {
      if (r.usedBytes === null || r.totalBytes === null || !(r.totalBytes > 0)) continue;
      const rec: CapacitySampleRecord = {
        id: sampleId(r.subject, now, opts.everyMs),
        version: 1,
        createdAt: now,
        subject: r.subject,
        usedBytes: r.usedBytes,
        totalBytes: r.totalBytes,
        at: now.toISOString(),
      };
      try {
        await opts.store.put("capacity-sample", rec);
        written++;
      } catch (e) {
        // Exists: this interval is already written. Anything else loses this sample only.
        if (!isPortError(e, "Exists")) continue;
      }
    }
    return written;
  };

  const schedule = (): void => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (!running) return;
    timer = setTimer(() => {
      timer = null;
      void sampleNow();
    }, opts.everyMs);
  };

  const sampleNow = (): Promise<number> => {
    inflight ??= write().finally(() => {
      inflight = null;
      schedule();
    });
    return inflight;
  };

  return {
    start() {
      if (running) return;
      running = true;
      void sampleNow();
    },
    stop() {
      running = false;
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
    sampleNow,
    async idle() {
      if (inflight) await inflight.catch(() => undefined);
    },
  };
};
