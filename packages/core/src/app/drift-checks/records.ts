// The `drift-check` and `reconcile-setting` record stores (spec 073). The store has no delete, so a
// check lives in a ring of DRIFT_CHECK_RETENTION slots: run number N is written over the slot
// N % RETENTION (compare-and-set), so storage is bounded by construction and a read sees exactly
// the latest RETENTION runs. A check's public id is `drift-check:<N>`. Neither store ever holds a
// secret or an attribute value: callers hand it findings that are names only and diffs that were
// redacted and capped before they arrived.
import type { DriftCheckView, ReconcileSetting } from "@infra-plane/contracts";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";

export const DRIFT_CHECK_RETENTION = 60;

export interface DriftCheckRecord extends StoredRecord {
  /** Run number, counting from 1; the slot is `seq % RETENTION`. */
  readonly seq: number;
  readonly check: Omit<DriftCheckView, "id">;
}

export interface DriftCheckStore {
  /** The latest checks, newest first, at most `limit` (and at most the retention). */
  recent(limit?: number): Promise<DriftCheckView[]>;
  /** One check by its public id; null when it was never written or its slot was reused. */
  get(id: string): Promise<DriftCheckView | null>;
  /** Writes the next run, replacing the oldest when the ring is full. */
  append(check: Omit<DriftCheckView, "id">): Promise<DriftCheckView>;
}

export const driftCheckIdOf = (seq: number): string => `drift-check:${seq}`;

const viewOf = (r: DriftCheckRecord): DriftCheckView => ({ id: driftCheckIdOf(r.seq), ...r.check });

export const createDriftCheckStore = (store: RecordStorePort): DriftCheckStore => {
  const all = async (): Promise<DriftCheckRecord[]> => {
    const res = await store.query<DriftCheckRecord>(
      "drift-check",
      {},
      { limit: DRIFT_CHECK_RETENTION + 10 },
    );
    return res.items.sort((a, b) => b.seq - a.seq).slice(0, DRIFT_CHECK_RETENTION);
  };
  return {
    async recent(limit = DRIFT_CHECK_RETENTION) {
      return (await all()).slice(0, limit).map(viewOf);
    },
    async get(id) {
      const m = /^drift-check:(\d+)$/.exec(id);
      if (!m) return null;
      const seq = Number(m[1]);
      const rec = await store.get<DriftCheckRecord>(
        "drift-check",
        `drift-check:slot:${seq % DRIFT_CHECK_RETENTION}`,
      );
      return rec && rec.seq === seq ? viewOf(rec) : null;
    },
    async append(check) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const seq = ((await all())[0]?.seq ?? 0) + 1;
        const id = `drift-check:slot:${seq % DRIFT_CHECK_RETENTION}`;
        const existing = await store.get<DriftCheckRecord>("drift-check", id);
        const next: DriftCheckRecord = {
          id,
          version: existing ? existing.version + 1 : 1,
          createdAt: new Date(check.finishedAt),
          seq,
          check,
        };
        try {
          if (existing) await store.compareAndSet("drift-check", id, existing.version, next);
          else await store.put("drift-check", next);
          return viewOf(next);
        } catch (e) {
          if (isPortError(e, "VersionConflict") || isPortError(e, "Exists")) continue;
          throw e;
        }
      }
      throw new Error("could not write the drift-check record");
    },
  };
};

export interface ReconcileSettingRecord extends StoredRecord, ReconcileSetting {}

export interface ReconcileSettingStore {
  get(stack: string): Promise<ReconcileSetting | null>;
  /** Stores the setting for a stack, replacing an earlier one. */
  set(setting: ReconcileSetting): Promise<ReconcileSetting>;
}

const settingIdOf = (stack: string): string => `reconcile-setting:${stack}`;

const settingOf = (r: ReconcileSettingRecord): ReconcileSetting => ({
  stack: r.stack,
  enabled: r.enabled,
  setBy: r.setBy,
  setAt: r.setAt,
});

export const createReconcileSettingStore = (store: RecordStorePort): ReconcileSettingStore => ({
  async get(stack) {
    const r = await store.get<ReconcileSettingRecord>("reconcile-setting", settingIdOf(stack));
    return r ? settingOf(r) : null;
  },
  async set(setting) {
    const id = settingIdOf(setting.stack);
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await store.get<ReconcileSettingRecord>("reconcile-setting", id);
      const next: ReconcileSettingRecord = {
        id,
        version: existing ? existing.version + 1 : 1,
        createdAt: existing?.createdAt ?? new Date(setting.setAt),
        stack: setting.stack,
        enabled: setting.enabled,
        setBy: setting.setBy,
        setAt: setting.setAt,
      };
      try {
        if (existing) await store.compareAndSet("reconcile-setting", id, existing.version, next);
        else await store.put("reconcile-setting", next);
        return settingOf(next);
      } catch (e) {
        if (isPortError(e, "VersionConflict") || isPortError(e, "Exists")) continue;
        throw e;
      }
    }
    throw new Error("could not write the reconcile-setting record");
  },
});
