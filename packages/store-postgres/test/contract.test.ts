import { recordStoreContract } from "@infra-plane/core/test/contract";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPostgresStore, migrate } from "../src/index.js";

let container: StartedPostgreSqlContainer;
let url: string;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18-alpine").start();
  url = container.getConnectionUri();
  await migrate(url);
}, 120_000);

afterAll(async () => {
  await container?.stop();
});

async function withClient<R>(fn: (c: pg.Client) => Promise<R>): Promise<R> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

recordStoreContract("postgres", async () => {
  await withClient((c) => c.query("TRUNCATE records"));
  const store = createPostgresStore({ connectionString: url });
  return { store, cleanup: () => store.close() };
});

describe("postgres specifics", () => {
  it("migrate is idempotent", async () => {
    expect(await migrate(url)).toEqual([]);
  });

  it("rejects raw UPDATE and DELETE on an audit row via the trigger", async () => {
    const store = createPostgresStore({ connectionString: url });
    try {
      await store.append("audit", () => ({
        id: "trigger-1",
        version: 1,
        createdAt: new Date(),
        seq: 0,
      }));
      await withClient(async (c) => {
        await expect(
          c.query(`UPDATE records SET version = 2 WHERE type = 'audit' AND id = 'trigger-1'`),
        ).rejects.toThrow(/append-only/);
        await expect(
          c.query(`DELETE FROM records WHERE type = 'audit' AND id = 'trigger-1'`),
        ).rejects.toThrow(/append-only/);
      });
    } finally {
      await store.close();
    }
  });

  it("rejects raw UPDATE and DELETE on a restore-proof row via the trigger", async () => {
    const store = createPostgresStore({ connectionString: url });
    try {
      await store.append("restore-proof", () => ({
        id: "trigger-proof-1",
        version: 1,
        createdAt: new Date(),
      }));
      await withClient(async (c) => {
        await expect(
          c.query(
            `UPDATE records SET version = 2 WHERE type = 'restore-proof' AND id = 'trigger-proof-1'`,
          ),
        ).rejects.toThrow(/append-only/);
        await expect(
          c.query(`DELETE FROM records WHERE type = 'restore-proof' AND id = 'trigger-proof-1'`),
        ).rejects.toThrow(/append-only/);
      });
    } finally {
      await store.close();
    }
  });

  it("stores inbox-disposition records generically (no migration) and updates them", async () => {
    const store = createPostgresStore({ connectionString: url });
    try {
      const first = {
        id: "plan.pending:p1",
        version: 1,
        createdAt: new Date("2026-12-11T12:00:00Z"),
        kind: "snooze",
      };
      await store.put("inbox-disposition", first);
      await store.compareAndSet("inbox-disposition", first.id, 1, {
        ...first,
        version: 2,
        kind: "cleared",
      });
      const got = await store.get<typeof first>("inbox-disposition", first.id);
      expect(got?.kind).toBe("cleared");
      expect(store.capabilities("inbox-disposition").appendOnly).toBe(false);
      await expect(
        store.compareAndSet("inbox-disposition", first.id, 1, { ...first, version: 2 }),
      ).rejects.toMatchObject({ code: "VersionConflict" });
    } finally {
      await store.close();
    }
  });

  it.each([
    "alert",
    "alert-group",
    "heartbeat",
    "notification",
    "wiki",
    "audit-export",
    "audit-export-state",
  ] as const)("stores %s records generically (no migration) and updates them", async (type) => {
    const store = createPostgresStore({ connectionString: url });
    try {
      const first = {
        id: `${type}-1`,
        version: 1,
        createdAt: new Date("2026-12-11T12:00:00Z"),
        state: "open",
      };
      await store.put(type, first);
      await store.compareAndSet(type, first.id, 1, { ...first, version: 2, state: "closed" });
      const got = await store.get<typeof first>(type, first.id);
      expect(got?.state).toBe("closed");
      expect(store.capabilities(type).appendOnly).toBe(false);
      await expect(
        store.compareAndSet(type, first.id, 1, { ...first, version: 2 }),
      ).rejects.toMatchObject({ code: "VersionConflict" });
    } finally {
      await store.close();
    }
  });

  it("maps connection failure to Unreachable and ping to false", async () => {
    const store = createPostgresStore({
      connectionString: "postgres://u:p@127.0.0.1:1/none",
    });
    try {
      expect(await store.ping()).toBe(false);
      await expect(store.get("plan", "x")).rejects.toMatchObject({ code: "Unreachable" });
    } finally {
      await store.close();
    }
  });
});
