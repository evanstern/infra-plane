import { describe, expect, it } from "vitest";
import type { GatewayStoredRecord, GatewayStorePort } from "../src/index.js";
import { createTaskBindings, TASK_BINDING_TTL_MS } from "../src/index.js";

const memoryStore = (): GatewayStorePort => {
  const rows = new Map<string, GatewayStoredRecord>();
  return {
    async get(_t, id) {
      return (rows.get(id) as never) ?? null;
    },
    async put(_t, record) {
      if (rows.has(record.id)) {
        const err = new Error("exists") as Error & { code: string };
        err.name = "PortError(Exists)";
        err.code = "Exists";
        throw err;
      }
      rows.set(record.id, record);
    },
    async compareAndSet(_t, id, _v, next) {
      rows.set(id, next);
    },
    async query() {
      return { items: [], nextCursor: null };
    },
  };
};

describe("task bindings (spec 175 D6)", () => {
  it("binds a handle to one caller on one upstream", async () => {
    const now = new Date("2026-12-17T12:00:00Z");
    const b = createTaskBindings(memoryStore(), () => now);
    await b.bind("demo", "agent:a", "h1", null);
    expect(await b.owns("demo", "agent:a", "h1")).toBe(true);
    expect(await b.owns("demo", "agent:b", "h1")).toBe(false);
    expect(await b.owns("other", "agent:a", "h1")).toBe(false);
    expect(await b.owns("demo", "agent:a", "h2")).toBe(false);
  });

  it("lapses after the result's ttl, or after 24 h without one", async () => {
    let now = new Date("2026-12-17T12:00:00Z");
    const b = createTaskBindings(memoryStore(), () => now);
    await b.bind("demo", "agent:a", "short", 1000);
    await b.bind("demo", "agent:a", "long", null);
    now = new Date(now.getTime() + 1001);
    expect(await b.owns("demo", "agent:a", "short")).toBe(false);
    expect(await b.owns("demo", "agent:a", "long")).toBe(true);
    now = new Date(now.getTime() + TASK_BINDING_TTL_MS);
    expect(await b.owns("demo", "agent:a", "long")).toBe(false);
  });

  it("binding the same handle again extends it", async () => {
    let now = new Date("2026-12-17T12:00:00Z");
    const b = createTaskBindings(memoryStore(), () => now);
    await b.bind("demo", "agent:a", "h", 1000);
    now = new Date(now.getTime() + 900);
    await b.bind("demo", "agent:a", "h", 1000);
    now = new Date(now.getTime() + 900);
    expect(await b.owns("demo", "agent:a", "h")).toBe(true);
  });
});
