// Minimal in-test RecordStorePort: Map-based, one async lock, transact rolls back by snapshot.
// Core tests cannot import an adapter package, so the gate tests run against this.
import { PortError } from "../../src/ports/errors.js";
import type {
  Page,
  PageResult,
  QueryFilter,
  RecordStorePort,
  RecordTx,
  RecordType,
  StoredRecord,
} from "../../src/ports/record-store.js";

type Tables = Map<RecordType, Map<string, StoredRecord>>;

const copy = <T>(v: T): T => structuredClone(v);

export interface MiniStore extends RecordStorePort {
  /** Direct write that bypasses the port (for seeding states the gate would never create). */
  seed(type: RecordType, record: StoredRecord): void;
}

export const createMiniStore = (): MiniStore => {
  let tables: Tables = new Map();
  let tail: Promise<unknown> = Promise.resolve();

  const table = (type: RecordType): Map<string, StoredRecord> => {
    let t = tables.get(type);
    if (!t) {
      t = new Map();
      tables.set(type, t);
    }
    return t;
  };

  const locked = <R>(fn: () => Promise<R>): Promise<R> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };

  const tx: RecordTx = {
    get: async <T extends StoredRecord>(type: RecordType, id: string) => {
      const r = table(type).get(id);
      return r ? (copy(r) as T) : null;
    },
    put: async (type, record) => {
      if (table(type).has(record.id)) throw new PortError("Exists", `${type} ${record.id} exists`);
      table(type).set(record.id, copy(record));
    },
    compareAndSet: async (type, id, expectedVersion, next) => {
      const cur = table(type).get(id);
      if (!cur) throw new PortError("NotFound", `${type} ${id} not found`);
      if (cur.version !== expectedVersion) throw new PortError("VersionConflict", "version");
      table(type).set(id, copy(next));
    },
  };

  const matches = (r: StoredRecord, f: QueryFilter): boolean => {
    if (f.from && r.createdAt < f.from) return false;
    if (f.to && r.createdAt > f.to) return false;
    return Object.entries(f.where ?? {}).every(([k, v]) =>
      Array.isArray(v) ? v.includes(r[k]) : (r[k] ?? null) === v,
    );
  };

  return {
    seed: (type, record) => {
      table(type).set(record.id, copy(record));
    },
    capabilities: () => ({
      appendOnly: false,
      transactions: true,
      conditionalWrite: true,
      retention: false,
    }),
    get: tx.get,
    put: (type, record) => locked(() => tx.put(type, record)),
    compareAndSet: (type, id, v, next) => locked(() => tx.compareAndSet(type, id, v, next)),
    query: async <T extends StoredRecord>(
      type: RecordType,
      filter: QueryFilter,
      page: Page,
    ): Promise<PageResult<T>> => {
      const all = [...table(type).values()]
        .filter((r) => matches(r, filter))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      const start = page.cursor ? Number(page.cursor) : 0;
      const items = all.slice(start, start + page.limit).map((r) => copy(r) as T);
      const end = start + page.limit;
      return { items, nextCursor: end < all.length ? String(end) : null };
    },
    append: <T extends StoredRecord>(type: RecordType, build: (prev: T | null) => T) =>
      locked(async () => {
        const rows = [...table(type).values()];
        const next = build((rows.at(-1) as T | undefined) ?? null);
        table(type).set(next.id, copy(next));
        return next;
      }),
    transact: <R>(fn: (t: RecordTx) => Promise<R>) =>
      locked(async () => {
        const snapshot: Tables = new Map(
          [...tables].map(([k, v]) => [k, new Map([...v].map(([id, r]) => [id, copy(r)]))]),
        );
        try {
          return await fn(tx);
        } catch (e) {
          tables = snapshot;
          throw e;
        }
      }),
    export: async (type, cursor) => {
      const all = [...table(type).values()].sort(
        (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
      );
      const start = cursor ? Number(cursor) : 0;
      const end = start + 100;
      return {
        items: all.slice(start, end).map(copy),
        nextCursor: end < all.length ? String(end) : null,
      };
    },
    import: async (type, records) => {
      for (const r of records) table(type).set(r.id, copy(r));
      return { count: records.length, contentHash: "" };
    },
    ping: async () => true,
    close: async () => undefined,
  };
};
