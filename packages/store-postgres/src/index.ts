// PostgreSQL record store (built-in adapter, ADR-0011) using Kysely over pg.
// All record types share one `records` table; see migrations/0001_init.sql.
import { AsyncLocalStorage } from "node:async_hooks";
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
import { Kysely, PostgresDialect, sql, type Transaction } from "kysely";
import pg from "pg";

export { migrate } from "./migrate.js";

interface RecordsTable {
  type: string;
  id: string;
  version: number;
  created_at: Date;
  seq: string | null;
  body: unknown;
}
interface DB {
  records: RecordsTable;
}
type Exec = Kysely<DB> | Transaction<DB>;

const APPEND_ONLY: ReadonlySet<RecordType> = new Set<RecordType>(["audit", "restore-proof"]);
const EXPORT_PAGE = 100;
/** First key of the two-int advisory lock taken by append; the second is a hash of the type. */
const APPEND_LOCK_KEY = 7001;

const CONNECTION_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "ETIMEDOUT",
  "EPIPE",
  "57P01",
  "57P02",
  "57P03",
  "08000",
  "08001",
  "08003",
  "08004",
  "08006",
]);

function translate(err: unknown): PortError {
  if (err instanceof PortError) return err;
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "23505") return new PortError("Exists", "record already exists", { cause: err });
  if (code === "23001") {
    return new PortError("Unsupported", "append-only record cannot change", { cause: err });
  }
  if (typeof code === "string" && CONNECTION_CODES.has(code)) {
    return new PortError("Unreachable", "record store is unreachable", { cause: err });
  }
  if (err instanceof AggregateError && err.errors.some((e) => CONNECTION_CODES.has(e?.code))) {
    return new PortError("Unreachable", "record store is unreachable", { cause: err });
  }
  if (
    /Connection terminated|connect ECONN|timeout exceeded when trying to connect/i.test(String(err))
  ) {
    return new PortError("Unreachable", "record store is unreachable", { cause: err });
  }
  throw err;
}

async function guard<R>(fn: () => Promise<R>): Promise<R> {
  try {
    return await fn();
  } catch (err) {
    throw translate(err);
  }
}

const encodeCursor = (createdAt: Date, id: string): string =>
  Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString("base64url");

function decodeCursor(cursor: string): { at: Date; id: string } {
  try {
    const [iso, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as [
      string,
      string,
    ];
    const at = new Date(iso);
    if (Number.isNaN(at.getTime()) || typeof id !== "string") throw new Error("bad cursor");
    return { at, id };
  } catch (cause) {
    throw new PortError("Invalid", "invalid cursor", { cause });
  }
}

function toRecord<T extends StoredRecord>(row: RecordsTable): T {
  return { ...(row.body as object), createdAt: new Date(row.created_at) } as T;
}

function contentHash(records: readonly StoredRecord[]): string {
  const sorted = [...records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
}

function rowOf(type: RecordType, r: StoredRecord, seq: number | null) {
  return {
    type,
    id: r.id,
    version: r.version,
    created_at: r.createdAt,
    seq: seq === null ? null : String(seq),
    // Stored as text and cast by Postgres, so arrays and scalars never hit pg's own serializer.
    body: JSON.stringify(r),
  };
}

export function createPostgresStore(opts: { connectionString: string }): RecordStorePort {
  const pool = new pg.Pool({ connectionString: opts.connectionString });
  // An idle-client error (for example a server restart) must not crash the process.
  pool.on("error", () => undefined);
  const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
  const current = new AsyncLocalStorage<Transaction<DB>>();
  const exec = (): Exec => current.getStore() ?? db;

  const ops = (e: Exec): RecordTx => ({
    async get<T extends StoredRecord>(type: RecordType, id: string): Promise<T | null> {
      const row = await e
        .selectFrom("records")
        .selectAll()
        .where("type", "=", type)
        .where("id", "=", id)
        .executeTakeFirst();
      return row ? toRecord<T>(row) : null;
    },
    async put(type, record) {
      if (APPEND_ONLY.has(type)) {
        throw new PortError("Unsupported", `${type} is append-only; use append`);
      }
      await e
        .insertInto("records")
        .values(rowOf(type, record, null) as never)
        .execute();
    },
    async compareAndSet(type, id, expectedVersion, next) {
      if (APPEND_ONLY.has(type)) {
        throw new PortError("Unsupported", `${type} is append-only; it cannot be updated`);
      }
      const res = await e
        .updateTable("records")
        .set({
          version: next.version,
          created_at: next.createdAt,
          body: JSON.stringify(next) as never,
        })
        .where("type", "=", type)
        .where("id", "=", id)
        .where("version", "=", expectedVersion)
        .executeTakeFirst();
      if (Number(res.numUpdatedRows) === 0) {
        const exists = await e
          .selectFrom("records")
          .select("version")
          .where("type", "=", type)
          .where("id", "=", id)
          .executeTakeFirst();
        if (!exists) throw new PortError("NotFound", `${type} ${id} not found`);
        throw new PortError(
          "VersionConflict",
          `${type} ${id} is at version ${exists.version}, expected ${expectedVersion}`,
        );
      }
    },
  });

  /** Run fn in the ambient transaction, or open one. */
  async function inTx<R>(fn: (e: Transaction<DB>) => Promise<R>): Promise<R> {
    const ambient = current.getStore();
    if (ambient) return fn(ambient);
    return db.transaction().execute((trx) => current.run(trx, () => fn(trx)));
  }

  return {
    capabilities(type): StoreCapabilities {
      return {
        appendOnly: APPEND_ONLY.has(type),
        transactions: true,
        conditionalWrite: true,
        retention: true,
      };
    },

    get: (type, id) => guard(() => ops(exec()).get(type, id)),
    put: (type, record) => guard(() => ops(exec()).put(type, record)),
    compareAndSet: (type, id, expected, next) =>
      guard(() => ops(exec()).compareAndSet(type, id, expected, next)),

    query<T extends StoredRecord>(
      type: RecordType,
      filter: QueryFilter,
      page: Page,
    ): Promise<PageResult<T>> {
      return guard(async () => {
        let q = exec().selectFrom("records").selectAll().where("type", "=", type);
        if (filter.from) q = q.where("created_at", ">=", filter.from);
        if (filter.to) q = q.where("created_at", "<=", filter.to);
        for (const [field, value] of Object.entries(filter.where ?? {})) {
          if (Array.isArray(value)) {
            // "Any of"; an empty list matches nothing.
            q =
              value.length === 0
                ? q.where(sql<boolean>`false`)
                : q.where(
                    sql<boolean>`(body ->> ${field}) in (${sql.join(value.map((v) => String(v)))})`,
                  );
          } else {
            q =
              value === null
                ? q.where(sql<boolean>`(body ->> ${field}) is null`)
                : q.where(sql<boolean>`(body ->> ${field}) = ${String(value)}`);
          }
        }
        if (page.cursor) {
          const c = decodeCursor(page.cursor);
          q = q.where(
            sql<boolean>`(created_at, id collate "C") < (${c.at}::timestamptz, ${c.id}::text collate "C")`,
          );
        }
        const rows = await q
          .orderBy("created_at", "desc")
          .orderBy(sql`id collate "C"`, "desc")
          .limit(page.limit + 1)
          .execute();
        const items = rows.slice(0, page.limit);
        const last = items[items.length - 1];
        return {
          items: items.map((r) => toRecord<T>(r)),
          nextCursor:
            rows.length > page.limit && last ? encodeCursor(last.created_at, last.id) : null,
        };
      });
    },

    append<T extends StoredRecord>(type: RecordType, build: (prev: T | null) => T): Promise<T> {
      return guard(async () => {
        if (!APPEND_ONLY.has(type)) {
          throw new PortError("Unsupported", `${type} is not append-only`);
        }
        return inTx(async (trx) => {
          // Single writer per type for the rest of this transaction.
          await sql`select pg_advisory_xact_lock(${APPEND_LOCK_KEY}, hashtext(${type}))`.execute(
            trx,
          );
          const last = await trx
            .selectFrom("records")
            .selectAll()
            .where("type", "=", type)
            .orderBy("seq", "desc")
            .limit(1)
            .executeTakeFirst();
          const next = build(last ? toRecord<T>(last) : null);
          const nextSeq = typeof next.seq === "number" ? next.seq : last ? Number(last.seq) + 1 : 0;
          await trx
            .insertInto("records")
            .values(rowOf(type, next, nextSeq) as never)
            .execute();
          return next;
        });
      });
    },

    transact<R>(fn: (tx: RecordTx) => Promise<R>): Promise<R> {
      // Translate vendor errors raised by the tx operations too: the gate catches PortError codes
      // (for example Exists on a racing insert) inside its callback, before the outer guard runs.
      return guard(() =>
        inTx((trx) => {
          const raw = ops(trx);
          const tx: RecordTx = {
            get: (type, id) => guard(() => raw.get(type, id)),
            put: (type, record) => guard(() => raw.put(type, record)),
            compareAndSet: (type, id, expected, next) =>
              guard(() => raw.compareAndSet(type, id, expected, next)),
          };
          return fn(tx);
        }),
      );
    },

    export(type, cursor): Promise<PageResult<StoredRecord>> {
      return guard(async () => {
        // Append-only types export in sequence order, never by timestamp (entries appended
        // in the same millisecond must keep their written order).
        if (APPEND_ONLY.has(type)) {
          const after = cursor === null ? -1 : Number(Buffer.from(cursor, "base64url").toString());
          const rows = await exec()
            .selectFrom("records")
            .selectAll()
            .where("type", "=", type)
            .where(sql<boolean>`seq > ${after}`)
            .orderBy("seq", "asc")
            .limit(EXPORT_PAGE + 1)
            .execute();
          const items = rows.slice(0, EXPORT_PAGE);
          const last = items[items.length - 1];
          return {
            items: items.map((r) => toRecord(r)),
            nextCursor:
              rows.length > EXPORT_PAGE && last
                ? Buffer.from(String(last.seq)).toString("base64url")
                : null,
          };
        }
        let q = exec().selectFrom("records").selectAll().where("type", "=", type);
        if (cursor) {
          const c = decodeCursor(cursor);
          q = q.where(
            sql<boolean>`(created_at, id collate "C") > (${c.at}::timestamptz, ${c.id}::text collate "C")`,
          );
        }
        const rows = await q
          .orderBy("created_at", "asc")
          .orderBy(sql`id collate "C"`, "asc")
          .limit(EXPORT_PAGE + 1)
          .execute();
        const items = rows.slice(0, EXPORT_PAGE);
        const last = items[items.length - 1];
        return {
          items: items.map((r) => toRecord(r)),
          nextCursor:
            rows.length > EXPORT_PAGE && last ? encodeCursor(last.created_at, last.id) : null,
        };
      });
    },

    import(type, records) {
      return guard(async () => {
        await inTx(async (trx) => {
          for (const r of records) {
            const seq = typeof r.seq === "number" ? r.seq : null;
            const base = trx.insertInto("records").values(rowOf(type, r, seq) as never);
            if (APPEND_ONLY.has(type)) {
              await base.onConflict((oc) => oc.columns(["type", "id"]).doNothing()).execute();
            } else {
              await base
                .onConflict((oc) =>
                  oc.columns(["type", "id"]).doUpdateSet({
                    version: r.version,
                    created_at: r.createdAt,
                    body: JSON.stringify(r) as never,
                  }),
                )
                .execute();
            }
          }
        });
        return { count: records.length, contentHash: contentHash(records) };
      });
    },

    async ping() {
      try {
        await sql`select 1`.execute(exec());
        return true;
      } catch {
        return false;
      }
    },

    async close() {
      await db.destroy();
    },
  };
}
