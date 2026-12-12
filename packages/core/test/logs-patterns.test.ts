// T008: patterns and "new since yesterday" (spec 061, research R4).
import { describe, expect, it } from "vitest";
import type { LogWorld } from "../src/app/logs/mapping.js";
import { computePatterns, templateOf } from "../src/app/logs/patterns.js";
import { createLogService } from "../src/app/logs/service.js";
import type { StoreLogLine } from "../src/ports/log-query.js";
import { stubLogStore } from "./support/stub-log-store.js";

describe("templateOf", () => {
  it("masks, in order, uuids, hex, times, ips, numbers and quoted strings", () => {
    expect(templateOf("connection refused to 10.0.12.5:5432")).toBe(
      "connection refused to <ip>:<n>",
    );
    expect(templateOf("req 3f2a9c1e-1b2c-4d5e-8f90-a1b2c3d4e5f6 failed")).toBe("req <uuid> failed");
    expect(templateOf("commit deadbeef0123 applied")).toBe("commit <hex> applied");
    expect(templateOf("at 2026-12-12T01:02:03.456Z and 2026-12-12 01:02:03 done")).toBe(
      "at <time> and <time> done",
    );
    expect(templateOf("timeout after 3000ms (try 3)")).toBe("timeout after <n>ms (try <n>)");
    expect(templateOf('user "alice smith" logged in')).toBe("user <str> logged in");
    expect(templateOf("peer fe80:0:0:0:1:2:3:4 gone")).toBe("peer <ip> gone");
  });

  it("keeps plain words and identifiers with letters before digits", () => {
    expect(templateOf("http2 handler ready")).toBe("http2 handler ready");
    expect(templateOf("12345678 items")).toBe("<n> items");
  });

  it("collapses whitespace and cuts at 200 characters", () => {
    expect(templateOf("a   b \t c")).toBe("a b c");
    expect(templateOf("x".repeat(300))).toHaveLength(200);
  });
});

const T0 = Date.parse("2026-12-12T12:00:00.000Z");
const line = (ageMin: number, text: string, host = "docker-example-01"): StoreLogLine => ({
  at: new Date(T0 - ageMin * 60_000),
  labels: { host },
  level: null,
  text,
});

describe("computePatterns", () => {
  it("lists a pattern absent from the previous window as new, with count, first seen and example", () => {
    const cur = [
      line(10, "connection refused to 10.0.0.5:5432"),
      line(20, "connection refused to 10.0.0.6:5432"),
      line(30, "GET /x 200"),
    ];
    const prev = [line(1500, "GET /x 200")];
    const r = computePatterns(cur, prev, () => "host:docker-example-01");
    expect(r).toEqual([
      {
        template: "connection refused to <ip>:<n>",
        count: 2,
        previousCount: 0,
        firstSeen: new Date(T0 - 20 * 60_000).toISOString(),
        example: "connection refused to 10.0.0.5:5432",
        entity: "host:docker-example-01",
        change: "new",
        factor: null,
      },
    ]);
  });

  it("lists a pattern that rose tenfold with at least 20 lines as rising, with the factor", () => {
    const cur = Array.from({ length: 80 }, (_, i) => line(i + 1, `cache miss for key ${i}`));
    const prev = Array.from({ length: 5 }, (_, i) => line(1500 + i, `cache miss for key ${i}`));
    const [p] = computePatterns(cur, prev, () => null);
    expect(p).toMatchObject({ change: "rising", count: 80, previousCount: 5, factor: 16 });
  });

  it("ignores a rise under 10x or under 20 lines, and a steady pattern", () => {
    const mk = (n: number, t: string) => Array.from({ length: n }, (_, i) => line(i + 1, t));
    expect(computePatterns(mk(19, "a 1"), mk(1, "a 1"), () => null)).toEqual([]);
    expect(computePatterns(mk(90, "a 1"), mk(10, "a 1"), () => null)).toEqual([]);
    expect(computePatterns(mk(30, "a 1"), mk(30, "a 1"), () => null)).toEqual([]);
  });

  it("sorts new first, then by count", () => {
    const mk = (n: number, t: string) => Array.from({ length: n }, (_, i) => line(i + 1, t));
    const cur = [...mk(2, "brand new"), ...mk(50, "rising thing 1"), ...mk(5, "another new")];
    const prev = mk(2, "rising thing 1");
    expect(computePatterns(cur, prev, () => null).map((p) => p.template)).toEqual([
      "another new",
      "brand new",
      "rising thing <n>",
    ]);
  });

  it("redacts and cuts the example", () => {
    const [p] = computePatterns([line(1, "login password=hunter2hunter2 ok")], [], () => null);
    expect(p?.example).not.toContain("hunter2hunter2");
  });
});

const world: LogWorld = {
  nodes: [],
  vms: [],
  hosts: [{ name: "docker-example-01", vmid: null }],
  stacks: [],
  workloads: [],
  services: [],
};
const setup = (lines: StoreLogLine[], limits: object = {}) => {
  const store = stubLogStore(lines);
  return {
    store,
    svc: createLogService({
      store,
      world: async () => world,
      clock: () => new Date(T0),
      limits,
    }),
  };
};
const H = 60;

describe("newSince", () => {
  it("compares the last 24 hours with the 24 before and says what was scanned", async () => {
    const { svc, store } = setup([
      line(30, "connection refused to 10.0.0.5:5432"),
      line(40, "GET /x 200"),
      line(24 * H + 40, "GET /x 200"),
    ]);
    const r = await svc.newSince({});
    expect(r.hours).toBe(24);
    expect(r.scanned).toBe(2);
    expect(r.sampled).toBe(false);
    expect(r.readAt).toBe(new Date(T0).toISOString());
    expect(r.patterns.map((p) => [p.template, p.change])).toEqual([
      ["connection refused to <ip>:<n>", "new"],
    ]);
    expect(r.patterns[0]?.entity).toBe("host:docker-example-01");
    const [cur, prev] = store.requests.map((q) => q.arg as { from: Date; to: Date });
    expect(T0 - (cur?.from.getTime() ?? 0)).toBe(24 * H * 60_000);
    expect(prev?.to.getTime()).toBe(cur?.from.getTime());
  });

  it("scopes to one entity and honours the hours", async () => {
    const { svc, store } = setup([]);
    await svc.newSince({ entity: "host:docker-example-01", hours: 6 });
    const q = store.requests[0]?.arg as { selectors: unknown; from: Date };
    expect(q.selectors).toEqual([[{ label: "host", value: "docker-example-01" }]]);
    expect(T0 - q.from.getTime()).toBe(6 * H * 60_000);
  });

  it("pages the store and says it sampled when the scan limit cuts a window", async () => {
    const lines = Array.from({ length: 30 }, (_, i) => line(i + 1, `event ${i}`));
    const { svc, store } = setup(lines, { patternScan: 12, apiLines: 5 });
    const r = await svc.newSince({});
    expect(r.scanned).toBe(12);
    expect(r.sampled).toBe(true);
    const limits = store.requests.map((q) => (q.arg as { limit: number }).limit);
    expect(limits.slice(0, 3)).toEqual([5, 5, 2]);
  });

  it("does not mark a window sampled when the store returned everything", async () => {
    const { svc } = setup([line(1, "a"), line(2, "b")], { patternScan: 12, apiLines: 5 });
    expect((await svc.newSince({})).sampled).toBe(false);
  });
});
