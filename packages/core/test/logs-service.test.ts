// T007: the log service (spec 061): query, native, count with gap filling, redaction and the 4 KB
// cut shared with runtime-logs, limits, and an unreachable store named.
import { describe, expect, it } from "vitest";
import type { LogWorld } from "../src/app/logs/mapping.js";
import { createLogService } from "../src/app/logs/service.js";
import { MAX_LOG_LINE_CHARS, redactAndCutLine } from "../src/app/runtime-logs.js";
import { GateError } from "../src/domain/plan.js";
import { PortError } from "../src/ports/errors.js";
import type { StoreLogLine } from "../src/ports/log-query.js";
import { stubLogStore } from "./support/stub-log-store.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const MIN = 60_000;
const world: LogWorld = {
  nodes: ["pve-example-01"],
  vms: [{ vmid: 100, name: "vm-docker-example" }],
  hosts: [{ name: "docker-example-01", vmid: 100 }],
  stacks: [{ host: "docker-example-01", name: "shop" }],
  workloads: [{ host: "docker-example-01", id: "abc123", name: "shop-web-1", stack: "shop" }],
  services: [{ name: "shop", placement: { stack: "shop" } }],
};
const line = (ageMin: number, text: string, over: Partial<StoreLogLine> = {}): StoreLogLine => ({
  at: new Date(NOW.getTime() - ageMin * MIN),
  labels: { host: "docker-example-01", container_name: "shop-web-1" },
  level: null,
  text,
  ...over,
});

const setup = (lines: StoreLogLine[] = [], opts: { limits?: object } = {}) => {
  const store = stubLogStore(lines);
  const svc = createLogService({
    store,
    world: async () => world,
    clock: () => NOW,
    ...opts,
  });
  return { store, svc };
};
const codeOf = async (p: Promise<unknown>): Promise<string | null> => {
  try {
    await p;
  } catch (e) {
    if (e instanceof GateError) return e.code;
    throw e;
  }
  return null;
};
const errOf = async (p: Promise<unknown>): Promise<GateError> => {
  try {
    await p;
  } catch (e) {
    if (e instanceof GateError) return e;
    throw e;
  }
  throw new Error("expected a GateError");
};

describe("query", () => {
  it("places entities on grouped selectors, lines on entities, newest first, with the native text", async () => {
    const { store, svc } = setup([
      line(30, "old", { level: "info" }),
      line(5, "new", { level: "error" }),
      line(10, "elsewhere", { labels: { host: "other" } }),
    ]);
    const page = await svc.query({ entities: ["workload:docker-example-01/abc123"], window: "1h" });
    expect(page.lines.map((l) => l.text)).toEqual(["new", "old"]);
    expect(page.lines[0]?.entity).toBe("workload:docker-example-01/abc123");
    expect(page.lines[0]?.level).toBe("error");
    expect(page.more).toBe(false);
    expect(page.readAt).toBe(NOW.toISOString());
    expect(page.retentionDays).toBe(30);
    expect(page.native?.language).toBe("StubQL");
    const asked = store.requests[0]?.arg as { selectors: unknown; from: Date; to: Date };
    expect(asked.selectors).toEqual([
      [
        { label: "host", value: "docker-example-01" },
        { label: "container_name", value: "shop-web-1" },
      ],
    ]);
    expect(asked.to).toEqual(NOW);
    expect(asked.from).toEqual(new Date(NOW.getTime() - 60 * MIN));
  });

  it("leaves lines the inventory cannot place with a null entity and their labels", async () => {
    const { svc } = setup([line(1, "stray", { labels: { app: "x" } })]);
    const page = await svc.query({});
    expect(page.lines[0]).toMatchObject({ entity: null, labels: { app: "x" } });
  });

  it("resolves the window: explicit from and to win, the default is the last hour", async () => {
    const { store, svc } = setup();
    await svc.query({ from: "2026-12-12T00:00:00.000Z", to: "2026-12-12T06:00:00.000Z" });
    await svc.query({});
    await svc.query({ window: "7d" });
    const q = (i: number) => store.requests[i]?.arg as { from: Date; to: Date };
    expect(q(0).from.toISOString()).toBe("2026-12-12T00:00:00.000Z");
    expect(q(0).to.toISOString()).toBe("2026-12-12T06:00:00.000Z");
    expect(NOW.getTime() - q(1).from.getTime()).toBe(60 * MIN);
    expect(NOW.getTime() - q(2).from.getTime()).toBe(7 * 24 * 60 * MIN);
  });

  it("refuses an empty or reversed window as logs.bad_query without a store request", async () => {
    const { store, svc } = setup();
    expect(
      await codeOf(svc.query({ from: "2026-12-12T06:00:00.000Z", to: "2026-12-12T00:00:00.000Z" })),
    ).toBe("logs.bad_query");
    expect(await codeOf(svc.query({ from: "2026-12-12T06:00:00.000Z", to: "nonsense" }))).toBe(
      "logs.bad_query",
    );
    expect(store.requests).toHaveLength(0);
  });

  it("redacts secrets and cuts a line at 4 KB, the same bytes runtime-logs serves", async () => {
    const long = "x".repeat(MAX_LOG_LINE_CHARS + 500);
    const secretLine =
      "connect failed password=hunter2hunter2 Authorization: Bearer abcdefghijklmnopqrstuvwxyz";
    const { svc } = setup([line(1, long), line(2, secretLine)]);
    const page = await svc.query({});
    expect(page.lines[0]?.text).toBe(redactAndCutLine(long));
    expect(page.lines[0]?.text.length).toBeLessThan(long.length);
    expect(page.lines[1]?.text).toBe(redactAndCutLine(secretLine));
    expect(page.lines[1]?.text).not.toContain("hunter2hunter2");
  });

  it("caps the limit at 500 for the UI and 5,000 otherwise, and says when more lines exist", async () => {
    const { store, svc } = setup(Array.from({ length: 700 }, (_, i) => line(1, `l${i}`)));
    await svc.query({ limit: 5000 }, "ui");
    await svc.query({ limit: 5000 }, "api");
    await svc.query({}, "ui");
    await svc.query({});
    const limits = store.requests.map((r) => (r.arg as { limit: number }).limit);
    expect(limits).toEqual([500, 5000, 500, 5000]);
    const page = await svc.query({ limit: 100 });
    expect(page.lines).toHaveLength(100);
    expect(page.more).toBe(true);
  });

  it("honours configured limits", async () => {
    const { store, svc } = setup([], { limits: { uiLines: 50, apiLines: 80 } });
    await svc.query({}, "ui");
    await svc.query({ limit: 1000 });
    expect(store.requests.map((r) => (r.arg as { limit: number }).limit)).toEqual([50, 80]);
  });

  it("refuses an entity it cannot place, naming it, before any store request", async () => {
    const { store, svc } = setup();
    const err = await errOf(svc.query({ entities: ["service:nope", "vm:100"] }));
    expect(err.code).toBe("logs.unplaced_entity");
    expect(err.message).toContain("service:nope");
    expect(err.details).toEqual({ unplaced: ["service:nope"] });
    expect(store.requests).toHaveLength(0);
  });

  it("names an unreachable store and does not claim a read", async () => {
    const { store, svc } = setup();
    store.failWith = new PortError("Unreachable", "connection failed");
    const err = await errOf(svc.query({}));
    expect(err.code).toBe("unreachable");
    expect(err.message).toContain("logs-example");
    const v = svc.view();
    expect(v.reachable).toBe(false);
    expect(v.error).toContain("logs-example");
    expect(v.lastRead).toBeNull();
  });

  it("maps a refused credential to logs.store_refused and a bad query to logs.bad_query", async () => {
    const { store, svc } = setup();
    store.failWith = new PortError("Forbidden", "refused");
    expect(await codeOf(svc.query({}))).toBe("logs.store_refused");
    store.failWith = new PortError("Invalid", "too many groups");
    expect(await codeOf(svc.query({}))).toBe("logs.bad_query");
  });
});

describe("native", () => {
  it("runs the text, places and cleans the lines and echoes the text", async () => {
    const fakeToken = ["abcdef", "1234567890zz"].join("");
    const { store, svc } = setup([line(2, `hello token=${fakeToken}`)]);
    const page = await svc.native({
      text: "anything",
      from: "2026-12-12T11:00:00.000Z",
      to: "2026-12-12T12:00:00.000Z",
      limit: 100,
    });
    expect(page.native).toEqual({ language: "StubQL", text: "anything" });
    expect(page.lines[0]?.entity).toBe("workload:docker-example-01/abc123");
    expect(page.lines[0]?.text).not.toContain(fakeToken);
    expect(store.requests[0]).toEqual({ method: "queryNative", arg: "anything" });
  });

  it("carries a refusal, redacted, as logs.store_refused", async () => {
    const { svc } = setup();
    const err = await errOf(
      svc.native({
        text: "bad",
        from: "2026-12-12T11:00:00.000Z",
        to: "2026-12-12T12:00:00.000Z",
        limit: 10,
      }),
    );
    expect(err.code).toBe("logs.store_refused");
    expect(err.message).toContain("cannot parse query");
    expect(err.message).not.toContain("abcdef123456");
  });

  it("is logs.no_native without a request when the store has no native query", async () => {
    const { store, svc } = setup();
    store.caps = { nativeQuery: false, language: null, retentionDays: null, labels: true };
    expect(
      await codeOf(
        svc.native({
          text: "x",
          from: "2026-12-12T11:00:00.000Z",
          to: "2026-12-12T12:00:00.000Z",
          limit: 10,
        }),
      ),
    ).toBe("logs.no_native");
    expect(store.requests).toHaveLength(0);
  });
});

describe("count", () => {
  it("fills empty buckets with zeros on the step grid, ascending", async () => {
    const { svc } = setup([line(150, "a"), line(149, "b"), line(5, "c")]);
    const r = await svc.count({ window: "24h", stepSec: 3600 });
    expect(r.stepSec).toBe(3600);
    expect(r.buckets).toHaveLength(25);
    expect(r.buckets.reduce((n, b) => n + b.count, 0)).toBe(3);
    const times = r.buckets.map((b) => Date.parse(b.at));
    for (let i = 1; i < times.length; i++)
      expect((times[i] ?? 0) - (times[i - 1] ?? 0)).toBe(3600_000);
    expect(r.buckets.filter((b) => b.count === 0).length).toBe(23);
    expect(r.native?.language).toBe("StubQL");
  });

  it("re-buckets a store's off-grid buckets onto the epoch grid", async () => {
    const { store, svc } = setup();
    store.countOverTime = async () => [
      { at: new Date("2026-12-12T11:10:00.000Z"), count: 2 },
      { at: new Date("2026-12-12T11:50:00.000Z"), count: 3 },
    ];
    const r = await svc.count({ window: "1h", stepSec: 3600 });
    expect(r.buckets.find((b) => b.at === "2026-12-12T11:00:00.000Z")?.count).toBe(5);
  });

  it("refuses a step that makes more than 10,000 points", async () => {
    const { store, svc } = setup();
    expect(await codeOf(svc.count({ window: "7d", stepSec: 1 }))).toBe("bad-input");
    expect(store.requests).toHaveLength(0);
  });
});

describe("view", () => {
  it("reports the store, its language and retention, and the last good read", async () => {
    const { svc } = setup([line(1, "x")]);
    expect(svc.view()).toMatchObject({
      configured: true,
      name: "logs-example",
      kind: "stub",
      language: "StubQL",
      nativeQuery: true,
      retentionDays: 30,
      reachable: true,
      lastRead: null,
      error: null,
    });
    await svc.query({});
    expect(svc.view().lastRead).toBe(NOW.toISOString());
  });
});
