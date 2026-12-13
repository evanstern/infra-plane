// Spec 123 T004: reading audit rows for a download. Time is the injected clock.
import { describe, expect, it } from "vitest";
import { readAuditRange } from "../src/app/audit-export/range.js";
import { createAuditService } from "../src/app/audit-service.js";
import { createMiniStore } from "./support/mini-store.js";

const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;

const seeded = async (n: number) => {
  const store = createMiniStore();
  let t = Date.parse("2026-12-12T12:00:00.000Z");
  const audit = createAuditService(
    store,
    () => {
      t += 1000;
      return new Date(t);
    },
    { readWindowSec: 0 },
  );
  for (let i = 0; i < n; i++) {
    await audit.record({
      actor: operator,
      surface: i % 2 === 0 ? "ui" : "mcp",
      tool: `t${i}`,
      kind: "read",
      outcome: "succeeded",
    });
  }
  return store;
};

describe("readAuditRange", () => {
  it("returns every row in seq order", async () => {
    const r = await readAuditRange(await seeded(5), {}, 100);
    expect(r.entries.map((e) => e.seq)).toEqual([0, 1, 2, 3, 4]);
    expect(r.truncated).toBe(false);
  });

  it("applies a seq range, from and to included", async () => {
    const r = await readAuditRange(await seeded(8), { fromSeq: 2, toSeq: 5 }, 100);
    expect(r.entries.map((e) => e.seq)).toEqual([2, 3, 4, 5]);
  });

  it("reads past a cursor", async () => {
    const r = await readAuditRange(await seeded(6), { afterSeq: 3 }, 100);
    expect(r.entries.map((e) => e.seq)).toEqual([4, 5]);
  });

  it("returns nothing for a range past the newest row", async () => {
    const r = await readAuditRange(await seeded(3), { fromSeq: 10 }, 100);
    expect(r.entries).toEqual([]);
  });

  it("keeps the newest rows at the cap and says where to continue", async () => {
    const r = await readAuditRange(await seeded(10), {}, 4);
    expect(r.entries.map((e) => e.seq)).toEqual([6, 7, 8, 9]);
    expect(r.truncated).toBe(true);
    expect(r.nextToSeq).toBe(5);
  });

  it("applies the audit filters", async () => {
    const r = await readAuditRange(await seeded(6), { filter: { surface: "mcp" } }, 100);
    expect(r.entries.map((e) => e.seq)).toEqual([1, 3, 5]);
  });

  it("applies a time range", async () => {
    const r = await readAuditRange(
      await seeded(6),
      {
        filter: {
          from: new Date("2026-12-12T12:00:03.000Z"),
          to: new Date("2026-12-12T12:00:05.000Z"),
        },
      },
      100,
    );
    expect(r.entries.map((e) => e.seq)).toEqual([2, 3, 4]);
  });
});
