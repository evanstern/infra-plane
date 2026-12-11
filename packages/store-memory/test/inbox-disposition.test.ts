// TASK-98 T002: the store accepts `inbox-disposition` as a plain versioned record.
import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../src/index.js";

describe("inbox-disposition records", () => {
  it("are not append-only, and update by compare-and-set", async () => {
    const store = createMemoryStore();
    expect(store.capabilities("inbox-disposition").appendOnly).toBe(false);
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
    await expect(
      store.compareAndSet("inbox-disposition", first.id, 1, { ...first, version: 2 }),
    ).rejects.toMatchObject({ code: "VersionConflict" });
  });
});
