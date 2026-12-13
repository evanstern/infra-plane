// TASK-68 T003 and spec 121: the store accepts the alert record types and the wiki record as plain versioned records.
import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../src/index.js";

describe.each([
  "alert",
  "alert-group",
  "heartbeat",
  "notification",
  "wiki",
  "audit-export",
  "audit-export-state",
] as const)("%s records", (type) => {
  it("are not append-only, and update by compare-and-set", async () => {
    const store = createMemoryStore();
    expect(store.capabilities(type).appendOnly).toBe(false);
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
    await expect(
      store.compareAndSet(type, first.id, 1, { ...first, version: 2 }),
    ).rejects.toMatchObject({ code: "VersionConflict" });
  });
});
