// Record-store contract suite (specs/001-vm-lifecycle/contracts/record-store-port.md, cases 1-8).
// Each adapter package calls recordStoreContract with a factory that returns a fresh, empty store.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RecordStorePort, RecordType, StoredRecord } from "../../src/index.js";

type Made = { store: RecordStorePort; cleanup(): Promise<void> };

interface Rec extends StoredRecord {
  readonly name: string;
  readonly kind?: string;
  readonly nested?: { readonly n: number; readonly tags: string[] };
}

interface AuditRec extends StoredRecord {
  readonly seq: number;
  readonly payload: string;
  readonly prevHash: string;
  readonly hash: string;
}

const GENESIS = "0".repeat(64);
const T0 = Date.parse("2026-01-01T00:00:00.000Z");

const rec = (id: string, over: Partial<Rec> = {}): Rec => ({
  id,
  version: 1,
  createdAt: new Date(T0),
  name: `name-${id}`,
  ...over,
});

const auditHash = (r: { id: string; seq: number; payload: string; prevHash: string }): string =>
  createHash("sha256")
    .update(JSON.stringify({ id: r.id, seq: r.seq, payload: r.payload, prevHash: r.prevHash }))
    .digest("hex");

async function exportAll(store: RecordStorePort, type: RecordType): Promise<StoredRecord[]> {
  const out: StoredRecord[] = [];
  let cursor: string | null = null;
  do {
    const page: { items: StoredRecord[]; nextCursor: string | null } = await store.export(
      type,
      cursor,
    );
    out.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return out;
}

export function recordStoreContract(name: string, makeStore: () => Promise<Made>): void {
  describe(`record-store contract: ${name}`, () => {
    let made: Made;
    let store: RecordStorePort;

    beforeEach(async () => {
      made = await makeStore();
      store = made.store;
    });
    afterEach(async () => {
      await made.cleanup();
    });

    it("1. put then get round-trips every field; a duplicate put fails with Exists", async () => {
      const r = rec("p-1", { kind: "x", nested: { n: 3, tags: ["a", "b"] } });
      await store.put("plan", r);
      const got = await store.get<Rec>("plan", "p-1");
      expect(got).toEqual(r);
      expect(got?.createdAt).toBeInstanceOf(Date);
      expect(await store.get("plan", "missing")).toBeNull();
      await expect(store.put("plan", rec("p-1"))).rejects.toMatchObject({ code: "Exists" });
      // Same id under another type is a different record.
      await store.put("approval", rec("p-1"));
    });

    it("2. compareAndSet fails on a stale version and succeeds once on the current one", async () => {
      await store.put("plan", rec("c-1"));
      await store.compareAndSet("plan", "c-1", 1, rec("c-1", { version: 2, name: "second" }));
      await expect(
        store.compareAndSet("plan", "c-1", 1, rec("c-1", { version: 3, name: "stale" })),
      ).rejects.toMatchObject({ code: "VersionConflict" });
      expect((await store.get<Rec>("plan", "c-1"))?.name).toBe("second");
      await store.compareAndSet("plan", "c-1", 2, rec("c-1", { version: 3, name: "third" }));
      expect((await store.get<Rec>("plan", "c-1"))?.version).toBe(3);
      await expect(
        store.compareAndSet("plan", "absent", 1, rec("absent", { version: 2 })),
      ).rejects.toMatchObject({ code: "NotFound" });
    });

    it("3. two concurrent compareAndSet calls on one version: exactly one wins", async () => {
      await store.put("plan", rec("r-1"));
      const attempt = (label: string) =>
        store.compareAndSet("plan", "r-1", 1, rec("r-1", { version: 2, name: label }));
      const results = await Promise.allSettled([attempt("a"), attempt("b")]);
      const won = results.filter((x) => x.status === "fulfilled");
      const lost = results.filter((x) => x.status === "rejected");
      expect(won).toHaveLength(1);
      expect(lost).toHaveLength(1);
      expect((lost[0] as PromiseRejectedResult).reason).toMatchObject({ code: "VersionConflict" });
      expect((await store.get<Rec>("plan", "r-1"))?.version).toBe(2);
    });

    it("4. transact rolls back every write when fn throws, and commits otherwise", async () => {
      await store.put("plan", rec("t-1"));
      await expect(
        store.transact(async (tx) => {
          await tx.put("plan", rec("t-2"));
          await tx.compareAndSet("plan", "t-1", 1, rec("t-1", { version: 2, name: "changed" }));
          await tx.put("approval", rec("t-3"));
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");
      expect(await store.get("plan", "t-2")).toBeNull();
      expect(await store.get("approval", "t-3")).toBeNull();
      expect((await store.get<Rec>("plan", "t-1"))?.version).toBe(1);

      const value = await store.transact(async (tx) => {
        await tx.put("plan", rec("t-4"));
        const seen = await tx.get<Rec>("plan", "t-4");
        return seen?.id;
      });
      expect(value).toBe("t-4");
      expect(await store.get("plan", "t-4")).not.toBeNull();
    });

    it("5. append under 50 concurrent writers yields a gap-free sequence and an unbroken chain", async () => {
      expect(store.capabilities("audit").appendOnly).toBe(true);
      const writers = Array.from({ length: 50 }, (_, i) =>
        store.append<AuditRec>("audit", (prev) => {
          const seq = prev ? prev.seq + 1 : 0;
          const prevHash = prev ? prev.hash : GENESIS;
          const id = `a-${String(seq).padStart(6, "0")}`;
          const payload = `writer-${i}`;
          return {
            id,
            version: 1,
            createdAt: new Date(),
            seq,
            payload,
            prevHash,
            hash: auditHash({ id, seq, payload, prevHash }),
          };
        }),
      );
      const appended = await Promise.all(writers);
      expect(new Set(appended.map((a) => a.id)).size).toBe(50);

      const all = (await exportAll(store, "audit")) as AuditRec[];
      expect(all).toHaveLength(50);
      all.sort((a, b) => a.seq - b.seq);
      let prevHash = GENESIS;
      all.forEach((entry, i) => {
        expect(entry.seq).toBe(i);
        expect(entry.prevHash).toBe(prevHash);
        expect(entry.hash).toBe(auditHash(entry));
        prevHash = entry.hash;
      });
    });

    it("5b. append-only order is append order, not timestamp or id order, across export pages", async () => {
      // Every entry shares one timestamp, and ids sort in REVERSE append order, so a store that
      // orders by (createdAt, id) hands build() the wrong prev and exports out of order.
      const sameInstant = new Date(T0);
      const total = 150;
      for (let i = 0; i < total; i++) {
        await store.append<AuditRec>("audit", (prev) => {
          const seq = prev ? prev.seq + 1 : 0;
          expect(seq).toBe(i);
          const prevHash = prev ? prev.hash : GENESIS;
          const id = `z-${String(10_000 - i).padStart(6, "0")}`;
          const payload = `entry-${i}`;
          return {
            id,
            version: 1,
            createdAt: sameInstant,
            seq,
            payload,
            prevHash,
            hash: auditHash({ id, seq, payload, prevHash }),
          };
        });
      }
      const all = (await exportAll(store, "audit")) as AuditRec[];
      expect(all.map((e) => e.seq)).toEqual(Array.from({ length: total }, (_, i) => i));
      let prevHash = GENESIS;
      for (const entry of all) {
        expect(entry.prevHash).toBe(prevHash);
        prevHash = entry.hash;
      }
    });

    it("6. append-only types reject put-style updates and deletes", async () => {
      expect(store.capabilities("audit").appendOnly).toBe(true);
      const first = await store.append<AuditRec>("audit", (prev) => ({
        id: "a-first",
        version: 1,
        createdAt: new Date(T0),
        seq: prev ? prev.seq + 1 : 0,
        payload: "original",
        prevHash: GENESIS,
        hash: "h",
      }));
      await expect(
        store.put("audit", { ...first, payload: "tampered" } as AuditRec),
      ).rejects.toMatchObject({ name: expect.stringMatching(/^PortError/) });
      await expect(
        store.compareAndSet("audit", first.id, 1, { ...first, version: 2, payload: "tampered" }),
      ).rejects.toMatchObject({ name: expect.stringMatching(/^PortError/) });
      await expect(
        store.transact((tx) => tx.put("audit", { ...first, payload: "tampered" } as AuditRec)),
      ).rejects.toMatchObject({ name: expect.stringMatching(/^PortError/) });
      expect((await store.get<AuditRec>("audit", first.id))?.payload).toBe("original");
    });

    it("6b. restore-proof is append-only: updates and deletes are refused", async () => {
      expect(store.capabilities("restore-proof").appendOnly).toBe(true);
      const first = await store.append<Rec>("restore-proof", () => ({
        id: "urn:infra-plane:restore-proof:p-first",
        version: 1,
        createdAt: new Date(T0),
        name: "original",
      }));
      await expect(
        store.put("restore-proof", { ...first, name: "tampered" } as Rec),
      ).rejects.toMatchObject({ name: expect.stringMatching(/^PortError/) });
      await expect(
        store.compareAndSet("restore-proof", first.id, 1, {
          ...first,
          version: 2,
          name: "tampered",
        }),
      ).rejects.toMatchObject({ name: expect.stringMatching(/^PortError/) });
      await expect(
        store.transact((tx) => tx.put("restore-proof", { ...first, name: "tampered" } as Rec)),
      ).rejects.toMatchObject({ name: expect.stringMatching(/^PortError/) });
      expect((await store.get<Rec>("restore-proof", first.id))?.name).toBe("original");
    });

    it("7. query filters by time range and attribute and pages without duplicates or gaps", async () => {
      // 25 records, one per minute; ids 20 and 21 share a createdAt to exercise tie-breaking.
      const all: Rec[] = [];
      for (let i = 0; i < 25; i++) {
        const minute = i === 21 ? 20 : i;
        all.push(
          rec(`q-${String(i).padStart(2, "0")}`, {
            createdAt: new Date(T0 + minute * 60_000),
            kind: i % 2 === 0 ? "even" : "odd",
          }),
        );
      }
      for (const r of all) await store.put("session", r);

      const newestFirst = (rs: Rec[]) =>
        [...rs].sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
        );

      async function pageAll(
        filter: Parameters<RecordStorePort["query"]>[1],
        limit: number,
      ): Promise<Rec[]> {
        const out: Rec[] = [];
        let cursor: string | undefined;
        for (let guard = 0; guard < 100; guard++) {
          const res = await store.query<Rec>("session", filter, {
            limit,
            ...(cursor ? { cursor } : {}),
          });
          out.push(...res.items);
          if (res.nextCursor === null) return out;
          cursor = res.nextCursor;
        }
        throw new Error("pagination did not terminate");
      }

      // Unfiltered, small pages: every record once, newest first.
      const everything = await pageAll({}, 4);
      expect(everything.map((r) => r.id)).toEqual(newestFirst(all).map((r) => r.id));

      // Attribute filter.
      const evens = await pageAll({ where: { kind: "even" } }, 3);
      expect(evens.map((r) => r.id)).toEqual(
        newestFirst(all.filter((r) => r.kind === "even")).map((r) => r.id),
      );

      // Time range (inclusive) combined with an attribute.
      const from = new Date(T0 + 5 * 60_000);
      const to = new Date(T0 + 15 * 60_000);
      const ranged = await pageAll({ from, to, where: { kind: "odd" } }, 2);
      expect(ranged.map((r) => r.id)).toEqual(
        newestFirst(
          all.filter((r) => r.kind === "odd" && r.createdAt >= from && r.createdAt <= to),
        ).map((r) => r.id),
      );

      // A page that exactly consumes the result ends without a phantom next page.
      const exact = await store.query<Rec>("session", { where: { kind: "nope" } }, { limit: 5 });
      expect(exact.items).toEqual([]);
      expect(exact.nextCursor).toBeNull();
    });

    it("7b. where accepts a list of values meaning any of; an empty list matches nothing", async () => {
      // 12 records, one per minute, cycling through three kinds, with a second scalar field.
      const all: Rec[] = [];
      for (let i = 0; i < 12; i++) {
        all.push(
          rec(`w-${String(i).padStart(2, "0")}`, {
            createdAt: new Date(T0 + i * 60_000),
            kind: ["a", "b", "c"][i % 3] as string,
            name: i % 2 === 0 ? "even" : "odd",
          }),
        );
      }
      for (const r of all) await store.put("session", r);

      const idsOf = async (filter: Parameters<RecordStorePort["query"]>[1]) => {
        const out: string[] = [];
        let cursor: string | undefined;
        for (let guard = 0; guard < 100; guard++) {
          const res = await store.query<Rec>("session", filter, {
            limit: 3,
            ...(cursor ? { cursor } : {}),
          });
          out.push(...res.items.map((r) => r.id));
          if (res.nextCursor === null) return out;
          cursor = res.nextCursor;
        }
        throw new Error("pagination did not terminate");
      };
      const expected = (pred: (r: Rec) => boolean) =>
        all
          .filter(pred)
          .map((r) => r.id)
          .reverse();

      // One element behaves as a scalar.
      expect(await idsOf({ where: { kind: ["a"] } })).toEqual(expected((r) => r.kind === "a"));
      // Two elements match either, newest first, across pages.
      expect(await idsOf({ where: { kind: ["a", "c"] } })).toEqual(
        expected((r) => r.kind === "a" || r.kind === "c"),
      );
      // An empty list matches nothing.
      expect(await idsOf({ where: { kind: [] } })).toEqual([]);
      // A list combined with a time range and a scalar field.
      const from = new Date(T0 + 2 * 60_000);
      const to = new Date(T0 + 9 * 60_000);
      expect(await idsOf({ from, to, where: { kind: ["a", "b"], name: "even" } })).toEqual(
        expected(
          (r) =>
            (r.kind === "a" || r.kind === "b") &&
            r.name === "even" &&
            r.createdAt >= from &&
            r.createdAt <= to,
        ),
      );
      // A scalar still matches only itself.
      expect(await idsOf({ where: { kind: "b" } })).toEqual(expected((r) => r.kind === "b"));
    });

    it("8. export then import into an empty store reproduces count and content hash", async () => {
      for (let i = 0; i < 12; i++) {
        await store.put(
          "plan",
          rec(`e-${String(i).padStart(2, "0")}`, {
            createdAt: new Date(T0 + i * 1000),
            nested: { n: i, tags: ["t"] },
          }),
        );
      }
      const exported = await exportAll(store, "plan");
      expect(exported).toHaveLength(12);

      const target = await makeStore();
      try {
        const imported = await target.store.import("plan", exported);
        expect(imported.count).toBe(12);
        expect(imported.contentHash).toMatch(/^[0-9a-f]{64}$/);
        expect(await target.store.get("plan", "e-05")).toEqual(exported[5]);

        // Idempotent: importing again changes nothing.
        const again = await target.store.import("plan", exported);
        expect(again).toEqual(imported);

        // The target's own export hashes identically when imported into a third store.
        const reExported = await exportAll(target.store, "plan");
        expect(reExported).toEqual(exported);
        const third = await makeStore();
        try {
          expect(await third.store.import("plan", reExported)).toEqual(imported);
        } finally {
          await third.cleanup();
        }
      } finally {
        await target.cleanup();
      }
    });

    it("9. task-log records round-trip, and compareAndSet enforces the version", async () => {
      const id = "urn:infra-plane:task-log:00000000-0000-7000-8000-000000000001:0";
      const first = {
        id,
        version: 1,
        createdAt: new Date(T0),
        planId: "urn:infra-plane:plan:00000000-0000-7000-8000-000000000001",
        step: 0,
        taskRef: "task-ref-1",
        lines: [{ n: 0, text: "line zero", at: "2026-01-01T00:00:01.000Z" }],
        cursor: 1,
        complete: false,
        truncated: false,
      };
      await store.put("task-log", first);
      expect(await store.get("task-log", id)).toEqual(first);
      const second = {
        ...first,
        version: 2,
        lines: [...first.lines, { n: 1, text: "line one", at: "2026-01-01T00:00:02.000Z" }],
        cursor: 2,
        complete: true,
      };
      await store.compareAndSet("task-log", id, 1, second);
      expect(await store.get("task-log", id)).toEqual(second);
      await expect(
        store.compareAndSet("task-log", id, 1, { ...second, version: 3 }),
      ).rejects.toMatchObject({ code: "VersionConflict" });
      expect((await store.get<StoredRecord>("task-log", id))?.version).toBe(2);
    });
  });
}
