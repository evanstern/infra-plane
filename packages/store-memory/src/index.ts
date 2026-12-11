// In-memory record store. Passes the same contract suite as the PostgreSQL adapter.
// Writes are serialised by a promise-chain mutex; transact snapshots and restores on failure.
import { createHash } from "node:crypto";
import {
  type Page,
  type PageResult,
  PortError,
  type QueryFilter,
  type RecordStorePort,
  type RecordTx,
  type RecordType,
  type StoreCapabilities,
  type StoredRecord,
} from "@infra-plane/core";

const APPEND_ONLY: ReadonlySet<RecordType> = new Set<RecordType>(["audit", "restore-proof"]);

const cmpAsc = (a: StoredRecord, b: StoredRecord): number =>
  a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const encodeCursor = (r: StoredRecord): string =>
  Buffer.from(JSON.stringify([r.createdAt.toISOString(), r.id])).toString("base64url");

function decodeCursor(cursor: string): { at: number; id: string } {
  try {
    const [iso, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as [
      string,
      string,
    ];
    const at = Date.parse(iso);
    if (Number.isNaN(at) || typeof id !== "string") throw new Error("bad cursor");
    return { at, id };
  } catch (cause) {
    throw new PortError("Invalid", "invalid cursor", { cause });
  }
}

function contentHash(records: readonly StoredRecord[]): string {
  const sorted = [...records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}

export function createMemoryStore(): RecordStorePort {
  let tables = new Map<RecordType, Map<string, StoredRecord>>();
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

  const snapshot = () => new Map([...tables].map(([k, v]) => [k, new Map(v)]));

  const doGet = <T extends StoredRecord>(type: RecordType, id: string): T | null => {
    const found = table(type).get(id);
    return found ? (structuredClone(found) as T) : null;
  };

  const doPut = (type: RecordType, record: StoredRecord): void => {
    if (APPEND_ONLY.has(type)) {
      throw new PortError("Unsupported", `${type} is append-only; use append`);
    }
    const t = table(type);
    if (t.has(record.id)) throw new PortError("Exists", `${type} ${record.id} already exists`);
    t.set(record.id, structuredClone(record));
  };

  const doCas = (
    type: RecordType,
    id: string,
    expectedVersion: number,
    next: StoredRecord,
  ): void => {
    if (APPEND_ONLY.has(type)) {
      throw new PortError("Unsupported", `${type} is append-only; it cannot be updated`);
    }
    const current = table(type).get(id);
    if (!current) throw new PortError("NotFound", `${type} ${id} not found`);
    if (current.version !== expectedVersion) {
      throw new PortError(
        "VersionConflict",
        `${type} ${id} is at version ${current.version}, expected ${expectedVersion}`,
      );
    }
    table(type).set(id, structuredClone(next));
  };

  const innerTx: RecordTx = {
    get: async (type, id) => doGet(type, id),
    put: async (type, record) => doPut(type, record),
    compareAndSet: async (type, id, expected, next) => doCas(type, id, expected, next),
  };

  // Append-only types are ordered by append order (their sequence), never by timestamp:
  // two entries appended in the same millisecond must keep the order they were written in.
  const appendOrder = new Map<string, number>();
  let appendCounter = 0;
  const orderOf = (r: StoredRecord): number => appendOrder.get(`${r.id}`) ?? -1;
  const sortedOf = (type: RecordType): StoredRecord[] =>
    APPEND_ONLY.has(type)
      ? [...table(type).values()].sort((a, b) => orderOf(a) - orderOf(b))
      : [...table(type).values()].sort(cmpAsc);

  return {
    capabilities(type): StoreCapabilities {
      return {
        appendOnly: APPEND_ONLY.has(type),
        transactions: true,
        conditionalWrite: true,
        retention: true,
      };
    },

    get: async (type, id) => doGet(type, id),
    put: (type, record) => locked(async () => doPut(type, record)),
    compareAndSet: (type, id, expected, next) =>
      locked(async () => doCas(type, id, expected, next)),

    async query<T extends StoredRecord>(
      type: RecordType,
      filter: QueryFilter,
      page: Page,
    ): Promise<PageResult<T>> {
      const from = filter.from?.getTime();
      const to = filter.to?.getTime();
      const where = Object.entries(filter.where ?? {});
      // Queries order by (createdAt, id) for every type, as the cursor does; sortedOf orders
      // append-only types by seq, which disagrees within one millisecond and broke paging.
      let rows = [...table(type).values()]
        .sort(cmpAsc)
        .reverse()
        .filter((r) => {
          const at = r.createdAt.getTime();
          if (from !== undefined && at < from) return false;
          if (to !== undefined && at > to) return false;
          return where.every(([k, v]) =>
            Array.isArray(v) ? v.includes(r[k] as string | number | boolean) : (r[k] ?? null) === v,
          );
        });
      if (page.cursor) {
        const c = decodeCursor(page.cursor);
        rows = rows.filter((r) => {
          const at = r.createdAt.getTime();
          return at < c.at || (at === c.at && r.id < c.id);
        });
      }
      const slice = rows.slice(0, page.limit);
      const last = slice[slice.length - 1];
      return {
        items: slice.map((r) => structuredClone(r) as T),
        nextCursor: rows.length > page.limit && last ? encodeCursor(last) : null,
      };
    },

    append<T extends StoredRecord>(type: RecordType, build: (prev: T | null) => T): Promise<T> {
      return locked(async () => {
        if (!APPEND_ONLY.has(type)) {
          throw new PortError("Unsupported", `${type} is not append-only`);
        }
        const all = sortedOf(type);
        const prev = all[all.length - 1];
        const next = build(prev ? (structuredClone(prev) as T) : null);
        const t = table(type);
        if (t.has(next.id)) throw new PortError("Exists", `${type} ${next.id} already exists`);
        t.set(next.id, structuredClone(next));
        appendOrder.set(next.id, appendCounter++);
        return structuredClone(next);
      });
    },

    transact<R>(fn: (tx: RecordTx) => Promise<R>): Promise<R> {
      return locked(async () => {
        const saved = snapshot();
        try {
          return await fn(innerTx);
        } catch (err) {
          tables = saved;
          throw err;
        }
      });
    },

    async export(type, cursor): Promise<PageResult<StoredRecord>> {
      const size = 100;
      let rows = sortedOf(type);
      if (APPEND_ONLY.has(type)) {
        const after = cursor === null ? -1 : Number(Buffer.from(cursor, "base64url").toString());
        rows = rows.filter((r) => orderOf(r) > after);
        const slice = rows.slice(0, size);
        const last = slice[slice.length - 1];
        return {
          items: slice.map((r) => structuredClone(r)),
          nextCursor:
            rows.length > size && last
              ? Buffer.from(String(orderOf(last))).toString("base64url")
              : null,
        };
      }
      if (cursor) {
        const c = decodeCursor(cursor);
        rows = rows.filter((r) => {
          const at = r.createdAt.getTime();
          return at > c.at || (at === c.at && r.id > c.id);
        });
      }
      const slice = rows.slice(0, size);
      const last = slice[slice.length - 1];
      return {
        items: slice.map((r) => structuredClone(r)),
        nextCursor: rows.length > size && last ? encodeCursor(last) : null,
      };
    },

    import(type, records) {
      return locked(async () => {
        const t = table(type);
        for (const r of records) {
          if (APPEND_ONLY.has(type) && t.has(r.id)) continue;
          t.set(r.id, structuredClone(r));
          if (APPEND_ONLY.has(type)) appendOrder.set(r.id, appendCounter++);
        }
        return { count: records.length, contentHash: contentHash(records) };
      });
    },

    ping: async () => true,
    close: async () => undefined,
  };
}
