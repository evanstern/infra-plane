import { describe, expect, it } from "vitest";
import { createAuditService, queryAudit } from "../src/app/audit-service.js";
import { auditKindOfEffect } from "../src/app/operations/invoke.js";
import { parseAuditQuery } from "../src/app/surface-views.js";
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
  kind: "change" as const,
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

  it("writes kind, hashes it, and leaves it off nothing: old entries without kind still verify", async () => {
    const store = fakeStore();
    const svc = createAuditService(store);
    const e = await svc.record({ ...input, kind: "read", outcome: "succeeded" });
    expect(e.kind).toBe("read");
    expect(await svc.verify()).toEqual({ intact: true });
    store.rows[0] = { ...(store.rows[0] as AuditEntry), kind: "change" };
    expect(await svc.verify()).toMatchObject({ intact: false, firstBrokenSeq: 0 });
  });
});

describe("audit read window (spec 101 D2)", () => {
  const read = {
    actor: { kind: "operator", issuer: "https://idp.example.internal", subject: "u1" } as const,
    surface: "ui" as const,
    tool: "get_plan",
    target: { planId: "p1" },
    args: { id: "p1" },
    outcome: "succeeded" as const,
    kind: "read" as const,
  };
  const clockAt = (start: string) => {
    let now = new Date(start).getTime();
    return {
      clock: () => new Date(now),
      advance: (ms: number) => {
        now += ms;
      },
    };
  };

  it("writes 90 identical reads over 3 minutes once, and the chain verifies", async () => {
    const store = fakeStore();
    const t = clockAt("2026-12-12T10:00:00.000Z");
    const svc = createAuditService(store, t.clock, { readWindowSec: 600 });
    const first = await svc.record(read);
    for (let i = 0; i < 89; i++) {
      t.advance(2000);
      const again = await svc.record(read);
      expect(again.id).toBe(first.id);
    }
    expect(store.rows).toHaveLength(1);
    expect(await svc.verify()).toEqual({ intact: true });
  });

  it("writes again once the window has passed since the last written row", async () => {
    const store = fakeStore();
    const t = clockAt("2026-12-12T10:00:00.000Z");
    const svc = createAuditService(store, t.clock, { readWindowSec: 600 });
    await svc.record(read);
    t.advance(599_000);
    await svc.record(read);
    expect(store.rows).toHaveLength(1);
    t.advance(1000);
    await svc.record(read);
    expect(store.rows).toHaveLength(2);
    // The window runs from the last written row, not the last skipped read.
    t.advance(599_000);
    await svc.record(read);
    expect(store.rows).toHaveLength(2);
    expect(await svc.verify()).toEqual({ intact: true });
  });

  it("keeps different actor, tool, target, args, surface and via apart", async () => {
    const store = fakeStore();
    const t = clockAt("2026-12-12T10:00:00.000Z");
    const svc = createAuditService(store, t.clock, { readWindowSec: 600 });
    await svc.record(read);
    await svc.record({ ...read, args: { id: "p2" } });
    await svc.record({ ...read, target: { planId: "p2" } });
    await svc.record({ ...read, tool: "list_plans" });
    await svc.record({ ...read, actor: { kind: "agent", keyId: "k1" } });
    await svc.record({ ...read, surface: "mcp" });
    await svc.record({ ...read, via: "assistant" });
    expect(store.rows).toHaveLength(7);
  });

  it("always writes refused and failed reads and every change", async () => {
    const store = fakeStore();
    const t = clockAt("2026-12-12T10:00:00.000Z");
    const svc = createAuditService(store, t.clock, { readWindowSec: 600 });
    await svc.record(read);
    await svc.record({ ...read, outcome: "refused", reason: "no" });
    await svc.record({ ...read, outcome: "refused", reason: "no" });
    await svc.record({ ...read, outcome: "failed", reason: "boom" });
    await svc.record({ ...read, kind: "change" });
    await svc.record({ ...read, kind: "change" });
    expect(store.rows).toHaveLength(6);
  });

  it("collapses the allowed and succeeded rows of a repeated read, each once per window (spec 101 D2)", async () => {
    const store = fakeStore();
    const t = clockAt("2026-12-12T10:00:00.000Z");
    const svc = createAuditService(store, t.clock, { readWindowSec: 600 });
    for (let i = 0; i < 90; i++) {
      await svc.record({ ...read, outcome: "allowed" });
      await svc.record(read);
      t.advance(2000);
    }
    const outcomes = store.rows.map((r) => (r as AuditEntry).outcome).sort();
    expect(outcomes).toEqual(["allowed", "succeeded"]);
    expect(await svc.verify()).toEqual({ intact: true });
  });

  it("writes a refused read every time, even inside the window (spec 101 D2)", async () => {
    const store = fakeStore();
    const t = clockAt("2026-12-12T10:00:00.000Z");
    const svc = createAuditService(store, t.clock, { readWindowSec: 600 });
    for (let i = 0; i < 5; i++) {
      await svc.record({ ...read, outcome: "refused", reason: "no" });
      t.advance(1000);
    }
    expect(store.rows).toHaveLength(5);
  });

  it("writes every read when the window is 0", async () => {
    const store = fakeStore();
    const t = clockAt("2026-12-12T10:00:00.000Z");
    const svc = createAuditService(store, t.clock, { readWindowSec: 0 });
    for (let i = 0; i < 5; i++) await svc.record(read);
    expect(store.rows).toHaveLength(5);
  });

  it("collapses concurrent identical reads", async () => {
    const store = fakeStore();
    const t = clockAt("2026-12-12T10:00:00.000Z");
    const svc = createAuditService(store, t.clock, { readWindowSec: 600 });
    await Promise.all(Array.from({ length: 10 }, () => svc.record(read)));
    expect(store.rows).toHaveLength(1);
  });

  it("bounds the remembered keys: an evicted key writes again", async () => {
    const store = fakeStore();
    const t = clockAt("2026-12-12T10:00:00.000Z");
    const svc = createAuditService(store, t.clock, { readWindowSec: 600 });
    await svc.record({ ...read, args: { n: -1 } });
    for (let i = 0; i < 5000; i++) await svc.record({ ...read, args: { n: i } });
    const before = store.rows.length;
    await svc.record({ ...read, args: { n: -1 } });
    expect(store.rows).toHaveLength(before + 1);
  }, 60_000);
});

describe("audit kind (spec 101 D1, D3)", () => {
  it("maps effect classes: read and ui look, record and change write", () => {
    expect(auditKindOfEffect("read")).toBe("read");
    expect(auditKindOfEffect("ui")).toBe("read");
    expect(auditKindOfEffect("record")).toBe("change");
    expect(auditKindOfEffect("change")).toBe("change");
  });

  it("queryAudit passes kind as an exact-match where field", async () => {
    const seen: QueryFilter[] = [];
    const store = {
      ...fakeStore(),
      query: async (_t: RecordType, f: QueryFilter) => {
        seen.push(f);
        return { items: [], nextCursor: null };
      },
    } as unknown as RecordStorePort;
    await queryAudit(store, { kind: "change" }, { limit: 10 });
    expect(seen[0]?.where).toEqual({ kind: "change" });
  });

  it("parseAuditQuery accepts read and change and refuses anything else", () => {
    expect(parseAuditQuery({ kind: "read" }).filter.kind).toBe("read");
    expect(parseAuditQuery({}).filter.kind).toBeUndefined();
    expect(() => parseAuditQuery({ kind: "bogus" })).toThrow(/kind must be one of/);
  });
});
