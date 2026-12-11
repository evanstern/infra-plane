import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import type { AuditEntry } from "../src/domain/audit.js";
import { GENESIS_HASH } from "../src/domain/audit.js";
import type {
  Page,
  PageResult,
  QueryFilter,
  RecordStorePort,
  RecordType,
  StoredRecord,
} from "../src/ports/record-store.js";

const fakeStore = (pageSize = 7): RecordStorePort & { rows: StoredRecord[] } => {
  const rows: StoredRecord[] = [];
  let lock: Promise<unknown> = Promise.resolve();
  const unsupported = (): never => {
    throw new Error("not used");
  };
  return {
    rows,
    capabilities: () => ({
      appendOnly: true,
      transactions: false,
      conditionalWrite: false,
      retention: false,
    }),
    append: <T extends StoredRecord>(_type: RecordType, build: (prev: T | null) => T) => {
      const run = lock.then(async () => {
        await new Promise((r) => setTimeout(r, 0));
        const next = build((rows.at(-1) as T | undefined) ?? null);
        rows.push(next);
        return next;
      });
      lock = run.catch(() => undefined);
      return run;
    },
    export: async (_type, cursor): Promise<PageResult<StoredRecord>> => {
      const start = cursor === null ? 0 : Number(cursor);
      const end = start + pageSize;
      return { items: rows.slice(start, end), nextCursor: end < rows.length ? String(end) : null };
    },
    get: async () => unsupported(),
    put: async () => unsupported(),
    compareAndSet: async () => unsupported(),
    query: async (_t: RecordType, _f: QueryFilter, _p: Page) => unsupported(),
    transact: async () => unsupported(),
    import: async () => unsupported(),
    ping: async () => true,
    close: async () => undefined,
  } as RecordStorePort & { rows: StoredRecord[] };
};

const input = {
  actor: { kind: "system" } as const,
  surface: "system" as const,
  tool: "t",
  outcome: "allowed" as const,
};

describe("audit service", () => {
  it("assigns gap-free seq under 50 concurrent writers and keeps the chain intact", async () => {
    const store = fakeStore();
    const svc = createAuditService(store);
    const entries = await Promise.all(
      Array.from({ length: 50 }, (_, i) => svc.record({ ...input, args: { i } })),
    );
    expect(entries.map((e) => e.seq).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 50 }, (_, i) => i),
    );
    expect(await svc.verify()).toEqual({ intact: true });
  });

  it("starts at the genesis hash", async () => {
    const svc = createAuditService(fakeStore());
    const e = await svc.record(input);
    expect(e.seq).toBe(0);
    expect(e.prevHash).toBe(GENESIS_HASH);
    expect(e.id).toMatch(/^urn:infra-plane:audit:/);
    expect(e.target).toBeNull();
    expect(e.planId).toBeNull();
    expect(e.reason).toBeNull();
  });

  it("redacts secrets in args", async () => {
    const store = fakeStore();
    const svc = createAuditService(store);
    const e = await svc.record({
      ...input,
      args: { password: "hunter2", nested: { token: "t" }, ok: 1 },
    });
    expect(e.args).toEqual({ password: "[redacted]", nested: { token: "[redacted]" }, ok: 1 });
    expect(JSON.stringify(store.rows)).not.toContain("hunter2");
  });

  it("uses the injected clock", async () => {
    const at = new Date("2026-05-05T00:00:00.000Z");
    const e = await createAuditService(fakeStore(), () => at).record(input);
    expect(e.at).toEqual(at);
    expect(e.createdAt).toEqual(at);
  });

  it("verify reports tampering in the store", async () => {
    const store = fakeStore(2);
    const svc = createAuditService(store);
    for (let i = 0; i < 5; i++) await svc.record(input);
    store.rows[3] = { ...(store.rows[3] as AuditEntry), tool: "evil" };
    expect(await svc.verify()).toMatchObject({ intact: false, firstBrokenSeq: 3 });
  });

  it("writes via, conversationId and turnId only when given, and the chain stays intact", async () => {
    const svc = createAuditService(fakeStore());
    const plain = await svc.record(input);
    const chat = await svc.record({
      ...input,
      via: "assistant",
      conversationId: "c1",
      turnId: "a1",
    });
    expect(Object.keys(plain)).not.toContain("via");
    expect(Object.keys(plain)).not.toContain("turnId");
    expect(chat).toMatchObject({ via: "assistant", conversationId: "c1", turnId: "a1" });
    expect(await svc.verify()).toEqual({ intact: true });
  });
});
