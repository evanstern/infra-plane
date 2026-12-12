// The `expiry-reading` record store (spec 065 D5). One record per `expiry.collect` run. The store
// has no delete, so retention is a ring of EXPIRY_RETENTION slots; a run writes over the oldest
// (compare-and-set). Reads see the newest EXPIRY_RETENTION readings.
import {
  EXPIRY_RETENTION,
  EXPIRY_WINDOWS_RECORD_ID,
  type ExpiryErrorWord,
  type ExpiryKind,
  type ExpiryWindowsPatch,
} from "@infra-plane/contracts";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";

export interface StoredExpiryItem {
  readonly id: string;
  readonly source: string;
  readonly kind: ExpiryKind;
  readonly subject: string;
  readonly entity: string | null;
  /** ISO. */
  readonly notAfter: string;
  readonly detail: string;
  readonly stale: boolean;
  readonly error: ExpiryErrorWord | null;
  /** ISO time of the read that produced the row. */
  readonly readAt: string;
}

export interface StoredTunnel {
  readonly id: string;
  readonly source: string;
  readonly subject: string;
  readonly entity: string | null;
  readonly online: boolean;
  readonly lastSeen: string | null;
  readonly stale: boolean;
  readonly error: ExpiryErrorWord | null;
  readonly readAt: string;
}

export interface StoredSourceStatus {
  readonly name: string;
  readonly adapter: string;
  readonly ok: boolean;
  readonly error: ExpiryErrorWord | null;
  readonly at: string;
  readonly lastGoodAt: string | null;
}

export interface ExpiryReadingRecord extends StoredRecord {
  /** Reading number, counting from 1; the slot is `seq % EXPIRY_RETENTION`. */
  readonly seq: number;
  readonly at: string;
  readonly items: readonly StoredExpiryItem[];
  readonly tunnels: readonly StoredTunnel[];
  readonly sources: readonly StoredSourceStatus[];
}

export interface ExpiryReadingStore {
  /** Newest first, at most EXPIRY_RETENTION. */
  recent(): Promise<ExpiryReadingRecord[]>;
  append(reading: {
    readonly at: Date;
    readonly items: readonly StoredExpiryItem[];
    readonly tunnels: readonly StoredTunnel[];
    readonly sources: readonly StoredSourceStatus[];
  }): Promise<ExpiryReadingRecord>;
}

export const createExpiryReadingStore = (store: RecordStorePort): ExpiryReadingStore => {
  const recent = async (): Promise<ExpiryReadingRecord[]> => {
    const res = await store.query<ExpiryReadingRecord>(
      "expiry-reading",
      {},
      { limit: EXPIRY_RETENTION + 10 },
    );
    return res.items.sort((a, b) => b.seq - a.seq).slice(0, EXPIRY_RETENTION);
  };
  return {
    recent,
    async append(r) {
      const latest = (await recent())[0];
      const seq = (latest?.seq ?? 0) + 1;
      const id = `expiry-reading:${seq % EXPIRY_RETENTION}`;
      const existing = await store.get<ExpiryReadingRecord>("expiry-reading", id);
      const next: ExpiryReadingRecord = {
        id,
        version: existing ? existing.version + 1 : 1,
        createdAt: r.at,
        seq,
        at: r.at.toISOString(),
        items: r.items,
        tunnels: r.tunnels,
        sources: r.sources,
      };
      try {
        if (existing) await store.compareAndSet("expiry-reading", id, existing.version, next);
        else await store.put("expiry-reading", next);
      } catch (err) {
        if (isPortError(err, "Exists") || isPortError(err, "VersionConflict")) {
          throw new Error("expiry reading: another collection wrote at the same time");
        }
        throw err;
      }
      return next;
    },
  };
};

/** The app's one window override record. `removed` marks a cleared override (no delete). */
export interface ExpiryWindowsRecord extends StoredRecord {
  readonly windows: ExpiryWindowsPatch;
  readonly removed: boolean;
  readonly updatedAt: string;
  readonly updatedBy: string;
}

export const windowsRecordId = EXPIRY_WINDOWS_RECORD_ID;
