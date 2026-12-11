import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  AgentKeyNameError,
  type AgentKeyRecord,
  createAgentKeyService,
  randomBase62,
} from "../src/app/agent-keys.js";
import { PortError } from "../src/ports/errors.js";
import type {
  Page,
  PageResult,
  QueryFilter,
  RecordStorePort,
  StoredRecord,
} from "../src/ports/record-store.js";

/** Just enough of a record store for agent keys: one table, put/get/CAS/where-query. */
const fakeStore = () => {
  const rows = new Map<string, StoredRecord>();
  let casCalls = 0;
  const unsupported = (): never => {
    throw new Error("not used");
  };
  const store: RecordStorePort = {
    capabilities: () => ({
      appendOnly: false,
      transactions: false,
      conditionalWrite: true,
      retention: false,
    }),
    get: async <T extends StoredRecord>(_t: unknown, id: string) =>
      (rows.has(id) ? structuredClone(rows.get(id)) : null) as T | null,
    put: async (_t, r) => {
      if (rows.has(r.id)) throw new PortError("Exists", "exists");
      rows.set(r.id, structuredClone(r));
    },
    compareAndSet: async (_t, id, expected, next) => {
      casCalls++;
      const cur = rows.get(id);
      if (!cur) throw new PortError("NotFound", "missing");
      if (cur.version !== expected) throw new PortError("VersionConflict", "conflict");
      rows.set(id, structuredClone(next));
    },
    query: async <T extends StoredRecord>(
      _t: unknown,
      filter: QueryFilter,
      page: Page,
    ): Promise<PageResult<T>> => {
      const where = Object.entries(filter.where ?? {});
      const items = [...rows.values()]
        .filter((r) => where.every(([k, v]) => r[k] === v))
        .slice(0, page.limit);
      return { items: structuredClone(items) as T[], nextCursor: null };
    },
    append: unsupported,
    transact: unsupported,
    export: unsupported,
    import: unsupported,
    ping: async () => true,
    close: async () => undefined,
  };
  return { store, rows, casCount: () => casCalls };
};

const clockAt = (start: number) => {
  let now = start;
  return { clock: () => new Date(now), advance: (ms: number) => (now += ms) };
};

describe("agent keys", () => {
  it("creates a key in the documented format and stores only its hash", async () => {
    const { store, rows } = fakeStore();
    const svc = createAgentKeyService(store);
    const { key, secret } = await svc.create("  ci bot ", "fake-operator");
    expect(secret).toMatch(/^ipk_[0-9A-Za-z]{8}_[0-9A-Za-z]{32}$/);
    expect(secret.slice(4, 12)).toBe(key.prefix);
    expect(key.name).toBe("ci bot");
    expect(key.id).toMatch(/^urn:infra-plane:agent-key:/);
    const stored = rows.get(key.id) as AgentKeyRecord;
    expect(stored.secretHash).toBe(createHash("sha256").update(secret).digest("hex"));
    expect(JSON.stringify(stored)).not.toContain(secret);
    expect(JSON.stringify(key)).not.toContain(stored.secretHash);
  });

  it("carries an optional tool-set id through create and verify; old records read as null", async () => {
    const { store, rows } = fakeStore();
    const svc = createAgentKeyService(store);
    const plain = await svc.create("plain", "op");
    expect(plain.key.toolSet).toBeNull();
    const scoped = await svc.create("scoped", "op", "agent.default");
    expect(scoped.key.toolSet).toBe("agent.default");
    expect((await svc.verify(scoped.secret))?.toolSet).toBe("agent.default");
    // A record written before the field existed has no toolSet property at all.
    const old = rows.get(plain.key.id) as { toolSet?: unknown };
    delete old.toolSet;
    expect((await svc.verify(plain.secret))?.toolSet).toBeNull();
    expect((await svc.list()).find((k) => k.name === "plain")?.toolSet).toBeNull();
  });

  it("refuses an empty or overlong name", async () => {
    const svc = createAgentKeyService(fakeStore().store);
    await expect(svc.create("   ", "op")).rejects.toBeInstanceOf(AgentKeyNameError);
    await expect(svc.create("x".repeat(101), "op")).rejects.toBeInstanceOf(AgentKeyNameError);
  });

  it("lists keys without secrets", async () => {
    const svc = createAgentKeyService(fakeStore().store);
    await svc.create("a", "op");
    await svc.create("b", "op");
    const list = await svc.list();
    expect(list.map((k) => k.name).sort()).toEqual(["a", "b"]);
    for (const k of list) expect(k).not.toHaveProperty("secretHash");
  });

  it("verifies a valid key and refuses wrong, malformed and revoked keys", async () => {
    const svc = createAgentKeyService(fakeStore().store);
    const { key, secret } = await svc.create("agent", "op");
    expect((await svc.verify(secret))?.id).toBe(key.id);
    const wrong = `${secret.slice(0, -1)}${secret.endsWith("A") ? "B" : "A"}`;
    expect(await svc.verify(wrong)).toBeNull();
    expect(await svc.verify("not-a-key")).toBeNull();
    expect(await svc.verify(`${secret}x`)).toBeNull();

    const revoked = await svc.revoke(key.id);
    expect(revoked?.revokedAt).not.toBeNull();
    expect(await svc.verify(secret)).toBeNull();
    // Revoking again is idempotent and keeps the first timestamp.
    expect((await svc.revoke(key.id))?.revokedAt).toBe(revoked?.revokedAt);
    expect(await svc.revoke("urn:infra-plane:agent-key:missing")).toBeNull();
  });

  it("updates lastUsedAt at most once a minute", async () => {
    const { store, rows, casCount } = fakeStore();
    const t = clockAt(Date.parse("2026-12-09T10:00:00Z"));
    const svc = createAgentKeyService(store, t.clock);
    const { key, secret } = await svc.create("agent", "op");
    await svc.verify(secret);
    expect((rows.get(key.id) as AgentKeyRecord).lastUsedAt).toBe("2026-12-09T10:00:00.000Z");
    t.advance(30_000);
    await svc.verify(secret);
    expect(casCount()).toBe(1);
    t.advance(31_000);
    await svc.verify(secret);
    expect(casCount()).toBe(2);
    const stored = rows.get(key.id) as AgentKeyRecord;
    expect(stored.lastUsedAt).toBe("2026-12-09T10:01:01.000Z");
    expect(stored.version).toBe(3);
  });

  it("survives a version conflict on touch and on revoke", async () => {
    const { store, rows } = fakeStore();
    const svc = createAgentKeyService(store);
    const { key, secret } = await svc.create("agent", "op");
    const realCas = store.compareAndSet;
    let first = true;
    store.compareAndSet = async (type, id, expected, next) => {
      if (first) {
        first = false;
        // Simulate another writer bumping the version first.
        const cur = rows.get(id) as AgentKeyRecord;
        rows.set(id, { ...cur, version: cur.version + 1 });
      }
      return realCas(type, id, expected, next);
    };
    expect((await svc.verify(secret))?.id).toBe(key.id);
    const revoked = await svc.revoke(key.id);
    expect(revoked?.revokedAt).not.toBeNull();
    expect(await svc.verify(secret)).toBeNull();
  });

  it("draws base62 characters only", () => {
    expect(randomBase62(500)).toMatch(/^[0-9A-Za-z]{500}$/);
  });
});
