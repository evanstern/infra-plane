// Spec 065 T001: readings are records (D5): one per run, stale on failure, 30 kept; the report
// derives states from the newest reading; window overrides are one record layered over the file,
// operator only, with a version check.
import { EXPIRY_RETENTION } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createJobRegistry, JOB_KINDS, type JobContext } from "../src/app/scheduler/jobs.js";
import {
  createExpiryCollectJob,
  createExpiryReadingStore,
  createExpiryService,
  EXPIRY_COLLECT_JOB_ID,
  PortError,
  seedExpirySchedule,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";
import { certItem, createStubExpiry, DAY } from "./support/stub-expiry.js";

const operator = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
const agent = { kind: "agent", keyId: "k1" } as const;

const setup = (opts: { fileWindows?: object } = {}) => {
  let now = new Date("2026-12-12T12:00:00.000Z");
  const store = createMiniStore();
  const a = createStubExpiry("tls-a", [
    certItem("tls-a", "wiki.example.internal", new Date(now.getTime() + 20 * DAY), "vm:9001"),
    certItem("tls-a", "www.example.internal", new Date(now.getTime() + 90 * DAY)),
  ]);
  const b = createStubExpiry(
    "ts-b",
    [],
    [{ id: "ts-b:tunnel:node-example", subject: "node-example", online: true, lastSeen: now }],
    "tailscale",
  );
  const service = createExpiryService({
    store,
    clock: () => now,
    sources: [a, b],
    ...(opts.fileWindows ? { fileWindows: opts.fileWindows } : {}),
    tunnelDownAfterMinutes: 30,
  });
  const collect = () => service.collect(new Date(now.getTime() + 600_000));
  return {
    store,
    a,
    b,
    service,
    collect,
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
    now: () => now,
  };
};

describe("expiry.collect", () => {
  it("stores one reading per run and serves the newest, soonest first, with states", async () => {
    const s = setup();
    expect((await s.service.report()).readAt).toBeNull();
    expect((await s.service.report()).configured).toBe(true);
    await s.collect();
    const r = await s.service.report();
    expect(r.items.map((i) => [i.subject, i.state, i.daysLeft, i.source])).toEqual([
      ["wiki.example.internal:443", "expiring", 20, "tls-a"],
      ["www.example.internal:443", "valid", 90, "tls-a"],
    ]);
    expect(r.items[0]).toMatchObject({ entity: "vm:9001", stale: false, error: null });
    expect(r.tunnels).toMatchObject([{ subject: "node-example", state: "up", source: "ts-b" }]);
    expect(r.sources.map((x) => [x.name, x.ok])).toEqual([
      ["tls-a", true],
      ["ts-b", true],
    ]);
    expect(await createExpiryReadingStore(s.store).recent()).toHaveLength(1);
  });

  it("states move with the clock without a new reading", async () => {
    const s = setup();
    await s.collect();
    s.advance(14 * DAY);
    const r = await s.service.report();
    expect(r.items[0]).toMatchObject({ daysLeft: 6, state: "expiring" });
    s.advance(7 * DAY);
    expect((await s.service.report()).items[0]).toMatchObject({ state: "expired" });
  });

  it("keeps a failing source's last items, stale with the error word, and other sources intact", async () => {
    const s = setup();
    await s.collect();
    s.advance(60_000);
    s.a.failWith = new PortError("Unreachable", "tls-a cannot be reached");
    await s.collect();
    const r = await s.service.report();
    expect(r.items).toHaveLength(2);
    expect(r.items.every((i) => i.stale && i.error === "unreachable")).toBe(true);
    expect(r.items[0]?.readAt).toBe("2026-12-12T12:00:00.000Z");
    expect(r.tunnels[0]).toMatchObject({ stale: false, error: null });
    const src = r.sources.find((x) => x.name === "tls-a");
    expect(src).toMatchObject({
      ok: false,
      error: "unreachable",
      lastGoodAt: "2026-12-12T12:00:00.000Z",
    });
    // It recovers.
    s.a.failWith = null;
    await s.collect();
    expect((await s.service.report()).items.every((i) => !i.stale)).toBe(true);
  });

  it("keeps each subject once when a read half-succeeds and then fails to store (an unreadable date)", async () => {
    const s = setup();
    await s.collect();
    s.advance(60_000);
    // The second item cannot be written down; the first was already taken from the same read.
    s.a.items = [
      certItem("tls-a", "wiki.example.internal", new Date(s.now().getTime() + 20 * DAY), "vm:9001"),
      certItem("tls-a", "www.example.internal", new Date(Number.NaN)),
    ];
    await s.collect();
    const r = await s.service.report();
    expect(r.items.map((i) => i.id).sort()).toEqual([
      "tls-a:certificate:wiki.example.internal:443",
      "tls-a:certificate:www.example.internal:443",
    ]);
    expect(r.items.every((i) => i.stale && i.error === "unreachable")).toBe(true);
    expect(r.items.every((i) => i.readAt === "2026-12-12T12:00:00.000Z")).toBe(true);
  });

  it("names the word for a refused credential", async () => {
    const s = setup();
    s.b.failWith = new PortError("Forbidden", "refused");
    await s.collect();
    expect((await s.service.report()).sources.find((x) => x.name === "ts-b")?.error).toBe(
      "forbidden",
    );
  });

  it("keeps one subject stale when only it failed", async () => {
    const s = setup();
    await s.collect();
    s.a.errors = [{ id: "tls-a:certificate:wiki.example.internal:443", word: "timeout" }];
    await s.collect();
    const r = await s.service.report();
    expect(r.items.find((i) => i.subject.startsWith("wiki"))).toMatchObject({
      stale: true,
      error: "timeout",
    });
    expect(r.items.find((i) => i.subject.startsWith("www"))).toMatchObject({ stale: false });
    expect(r.sources.find((x) => x.name === "tls-a")).toMatchObject({
      ok: false,
      error: "timeout",
    });
  });

  it("lists two sources reporting the same subject, each with its source", async () => {
    const s = setup();
    const dup = createStubExpiry("tls-c", [
      certItem("tls-c", "wiki.example.internal", new Date(s.now().getTime() + 5 * DAY)),
    ]);
    const svc = createExpiryService({ store: s.store, clock: s.now, sources: [s.a, dup] });
    await svc.collect(new Date(s.now().getTime() + 600_000));
    const subjects = (await svc.report()).items.filter(
      (i) => i.subject === "wiki.example.internal:443",
    );
    expect(subjects.map((i) => i.source).sort()).toEqual(["tls-a", "tls-c"]);
  });

  it("keeps the newest 30 readings", async () => {
    const s = setup();
    for (let n = 0; n < EXPIRY_RETENTION + 5; n++) {
      s.advance(1000);
      await s.collect();
    }
    const recent = await createExpiryReadingStore(s.store).recent();
    expect(recent).toHaveLength(EXPIRY_RETENTION);
    expect(recent[0]?.seq).toBe(EXPIRY_RETENTION + 5);
    expect(recent.at(-1)?.seq).toBe(6);
  });

  it("is not configured without a source", async () => {
    const svc = createExpiryService({
      store: createMiniStore(),
      clock: () => new Date(),
      sources: [],
    });
    expect(await svc.report()).toMatchObject({
      configured: false,
      items: [],
      tunnels: [],
      readAt: null,
    });
  });
});

describe("expiry.collect job kind", () => {
  const ctx = (): JobContext => {
    const now = new Date("2026-12-12T12:00:00.000Z");
    return {
      now,
      deadline: new Date(now.getTime() + 600_000),
      signal: new AbortController().signal,
      clock: () => now,
      sources: [],
    };
  };

  it("is a read job that registers into the job registry and is not a built-in kind", () => {
    const s = setup();
    const job = createExpiryCollectJob(s.service);
    expect(job.id).toBe(EXPIRY_COLLECT_JOB_ID);
    expect(job.id).toBe("expiry.collect");
    expect(job.effect).toBe("read");
    expect(
      createJobRegistry({ kinds: [...JOB_KINDS, job], sources: [] }).get("expiry.collect"),
    ).toBeDefined();
    expect(JOB_KINDS.map((k) => k.id)).not.toContain("expiry.collect");
  });

  it("succeeds with a row per source, fails only when every source failed", async () => {
    const s = setup();
    const job = createExpiryCollectJob(s.service);
    const ok = await job.run(ctx(), {});
    expect(ok.outcome).toBe("succeeded");
    expect(ok.rows).toEqual([
      { source: "tls-a", result: "read" },
      { source: "ts-b", result: "read" },
    ]);
    s.a.failWith = new PortError("Unreachable", "x");
    const part = await job.run(ctx(), {});
    expect(part.outcome).toBe("succeeded");
    expect(part.summary).toContain("failed: tls-a (unreachable)");
    s.b.failWith = new PortError("Forbidden", "x");
    expect((await job.run(ctx(), {})).outcome).toBe("failed");
  });
});

describe("seeding the schedule", () => {
  it("creates one expiry.collect schedule on first start and never again", async () => {
    const created: unknown[] = [];
    const scheduler = { create: async (_a: unknown, i: unknown) => void created.push(i) } as never;
    const store = createMiniStore();
    expect(await seedExpirySchedule(scheduler, store, "6h")).toBe(true);
    expect(created).toMatchObject([
      { jobKind: "expiry.collect", cadence: { kind: "every", n: 6, unit: "hours" } },
    ]);
    // The scheduler would have put a record; emulate it.
    await store.put("schedule", {
      id: "s1",
      version: 1,
      createdAt: new Date(),
      jobKind: "expiry.collect",
      deletedAt: "2026-12-13T00:00:00Z",
    });
    expect(await seedExpirySchedule(scheduler, store, "6h")).toBe(false);
    expect(created).toHaveLength(1);
  });
});

describe("window overrides", () => {
  it("layers one record over the file and shows the file value as the baseline", async () => {
    const s = setup({ fileWindows: { domain: { noticeDays: 45 } } });
    const before = await s.service.windows();
    expect(before.version).toBeNull();
    expect(before.effective.domain).toEqual({ noticeDays: 45, soonDays: 7 });
    const after = await s.service.setWindows(operator, { domain: { noticeDays: 60 } }, null);
    expect(after.version).toBe(1);
    expect(after.effective.domain.noticeDays).toBe(60);
    expect(after.baseline.domain.noticeDays).toBe(45);
    expect(after.sources.domain.noticeDays).toBe("app");
    expect(after.updatedBy).toBe("operator:https://idp.test|op-1");
    expect(after.previous).toEqual({});
  });

  it("the next evaluation uses it", async () => {
    const s = setup();
    await s.collect();
    expect((await s.service.report()).items[1]?.state).toBe("valid"); // 90 days left
    await s.service.setWindows(operator, { certificate: { noticeDays: 120 } }, null);
    expect((await s.service.report()).items[1]?.state).toBe("expiring");
  });

  it("is operator only", async () => {
    const s = setup();
    await expect(
      s.service.setWindows(agent, { domain: { noticeDays: 60 } }, null),
    ).rejects.toMatchObject({ code: "not-operator" });
    await expect(s.service.setWindows({ kind: "anonymous" }, {}, null)).rejects.toMatchObject({
      code: "not-operator",
    });
  });

  it("refuses a stale version with expiry.conflict", async () => {
    const s = setup();
    await s.service.setWindows(operator, { domain: { noticeDays: 60 } }, null);
    await expect(
      s.service.setWindows(operator, { domain: { noticeDays: 70 } }, null),
    ).rejects.toMatchObject({ code: "expiry.conflict" });
    const ok = await s.service.setWindows(operator, { domain: { noticeDays: 70 } }, 1);
    expect(ok.version).toBe(2);
    expect(ok.previous).toEqual({ domain: { noticeDays: 60 } });
  });

  it("refuses a soon window wider than the notice window, and bad values", async () => {
    const s = setup();
    await expect(
      s.service.setWindows(operator, { domain: { noticeDays: 5 } }, null),
    ).rejects.toMatchObject({ code: "expiry.invalid" });
    await expect(
      s.service.setWindows(operator, { domain: { noticeDays: 0 } } as never, null),
    ).rejects.toMatchObject({ code: "expiry.invalid" });
    await expect(s.service.setWindows(operator, { nope: {} } as never, null)).rejects.toMatchObject(
      { code: "expiry.invalid" },
    );
  });

  it("clears the overrides with an empty object, back to the file's values", async () => {
    const s = setup();
    await s.service.setWindows(operator, { domain: { noticeDays: 60 } }, null);
    const cleared = await s.service.setWindows(operator, {}, 1);
    expect(cleared.version).toBeNull();
    expect(cleared.effective.domain.noticeDays).toBe(30);
    // And can be set again over the tombstone.
    expect(
      (await s.service.setWindows(operator, { domain: { noticeDays: 40 } }, null)).effective.domain
        .noticeDays,
    ).toBe(40);
  });

  it("refuses without a source", async () => {
    const svc = createExpiryService({
      store: createMiniStore(),
      clock: () => new Date(),
      sources: [],
    });
    await expect(svc.setWindows(operator, {}, null)).rejects.toMatchObject({
      code: "expiry.not_configured",
    });
  });
});

describe("recheck (spec 111)", () => {
  it("reads every source again and returns the item's new row, or null for an unknown item", async () => {
    const s = setup();
    await s.collect();
    const id = s.a.items[0]?.id ?? "";
    const later = new Date(s.now().getTime() + 600_000);
    const before = (await s.service.report()).items.find((i) => i.id === id);
    s.a.items = s.a.items.map((i) =>
      i.id === id ? { ...i, notAfter: new Date(i.notAfter.getTime() + 60 * DAY) } : i,
    );
    const after = await s.service.recheck(id, later);
    expect(Date.parse(after?.notAfter ?? "")).toBe(Date.parse(before?.notAfter ?? "") + 60 * DAY);
    expect(await s.service.recheck("nope", later)).toBeNull();
  });
});
