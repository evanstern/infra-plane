// T014: the alerts event source for the Timeline (spec 059, FR-010).
import { describe, expect, it } from "vitest";
import { createAlertService } from "../src/app/alerts/service.js";
import { createTimelineService } from "../src/app/timeline.js";
import { createAlertEventSource } from "../src/app/timeline-alerts.js";
import { createMiniStore } from "./support/mini-store.js";
import {
  createStubHealth,
  createStubNotifier,
  downCheck,
  stubFormat,
} from "./support/stub-alerts.js";

const T0 = Date.parse("2026-12-11T10:00:00.000Z");
const MIN = 60_000;

const setup = (health = createStubHealth()) => {
  let t = T0;
  let n = 0;
  const store = createMiniStore();
  const notifier = createStubNotifier();
  const service = createAlertService({
    store,
    clock: () => new Date(t),
    senders: [{ name: "uptime", format: stubFormat, token: "t", staleAfterMs: 30 * MIN }],
    notifiers: [{ port: notifier, linkBase: null }],
    routes: [
      {
        name: "default",
        match: {},
        notifiers: ["phone"],
        sendResolved: false,
        repeatAfterMs: null,
      },
    ],
    health,
    newId: () => `g${++n}`,
    delivery: { setTimer: () => ({}), clearTimer: () => undefined },
  });
  const source = createAlertEventSource(store);
  const timeline = createTimelineService({ sources: [source] });
  return {
    service,
    notifier,
    source,
    timeline,
    advance: (ms: number) => {
      t += ms;
    },
  };
};

describe("alerts event source", () => {
  it("declares its three kinds", () => {
    expect(setup().source.kinds).toEqual(["alert.fired", "alert.resolved", "notification.sent"]);
  });

  it("maps a fired alert, a sender resolution and the push", async () => {
    const s = setup();
    await s.service.ingest("uptime", {
      alerts: [{ id: "disk", name: "Disk almost full", severity: "critical", entity: "vm:101" }],
    });
    await s.service.idle();
    s.advance(5 * MIN);
    await s.service.ingest("uptime", {
      alerts: [{ id: "disk", name: "Disk almost full", status: "resolved" }],
    });
    const page = await s.timeline.list({});
    expect(page.events.map((e) => [e.kind, e.outcome])).toEqual([
      ["alert.resolved", "ok"],
      ["notification.sent", "ok"],
      ["alert.fired", null],
    ]);
    const fired = page.events.find((e) => e.kind === "alert.fired");
    expect(fired).toMatchObject({
      actor: { kind: "system" },
      entity: "vm:101",
      source: "alerts",
      link: "/inbox/alert.group%3Ag1",
      at: new Date(T0).toISOString(),
    });
    expect(fired?.summary).toContain("sender uptime");
    const push = page.events.find((e) => e.kind === "notification.sent");
    expect(push).toMatchObject({ entity: "vm:101", link: "/inbox/alert.group%3Ag1" });
    expect(push?.summary).toContain("phone");
  });

  it("says a stale resolution is unknown", async () => {
    const s = setup();
    await s.service.ingest("uptime", { alerts: [{ id: "a", name: "A", entity: "vm:101" }] });
    s.advance(31 * MIN);
    await s.service.evaluateNow();
    const page = await s.timeline.list({ kind: "alert.resolved" });
    expect(page.events).toHaveLength(1);
    expect(page.events[0]).toMatchObject({ outcome: "unknown" });
    expect(page.events[0]?.summary).toContain("stale");
  });

  it("records a failed push with the outcome failed", async () => {
    const s = setup();
    s.notifier.failWith = "Forbidden";
    await s.service.ingest("uptime", { alerts: [{ id: "a", name: "A", entity: "vm:101" }] });
    await s.service.idle();
    const page = await s.timeline.list({ kind: "notification.sent" });
    expect(page.events.map((e) => e.outcome)).toEqual(["failed"]);
    expect(page.events[0]?.summary).toContain("Forbidden");
  });

  it("maps a group a detector opened, with no alert record", async () => {
    const health = createStubHealth([downCheck("nightly", "vm:105", "detectors")]);
    const s = setup(health);
    await s.service.evaluateNow();
    health.checks = [];
    s.advance(MIN);
    await s.service.evaluateNow();
    const page = await s.timeline.list({ kind: ["alert.fired", "alert.resolved"] });
    expect(page.events.map((e) => [e.kind, e.entity])).toEqual([
      ["alert.resolved", "vm:105"],
      ["alert.fired", "vm:105"],
    ]);
  });

  it("filters by entity, kind, actor and time window", async () => {
    const s = setup();
    await s.service.ingest("uptime", {
      alerts: [
        { id: "a", name: "A", entity: "vm:101" },
        { id: "b", name: "B", entity: "vm:202" },
      ],
    });
    s.advance(10 * MIN);
    await s.service.ingest("uptime", { alerts: [{ id: "c", name: "C", entity: "vm:101" }] });
    const onVm = await s.timeline.list({ entity: "vm:202", kind: "alert.fired" });
    expect(onVm.events).toHaveLength(1);
    const later = await s.timeline.list({
      kind: "alert.fired",
      from: new Date(T0 + 5 * MIN).toISOString(),
    });
    expect(later.events).toHaveLength(1);
    expect((await s.timeline.list({ actor: "agent:k1" })).events).toEqual([]);
    expect((await s.timeline.list({ actor: "system", kind: "alert.fired" })).events).toHaveLength(
      3,
    );
  });

  it("pages with the timeline cursor", async () => {
    const s = setup();
    for (let i = 0; i < 4; i++) {
      s.advance(MIN);
      await s.service.ingest("uptime", {
        alerts: [{ id: `a${i}`, name: `A${i}`, entity: "vm:101" }],
      });
    }
    const first = await s.timeline.list({ kind: "alert.fired", limit: 3 });
    expect(first.events).toHaveLength(3);
    const second = await s.timeline.list({
      kind: "alert.fired",
      limit: 3,
      ...(first.nextCursor ? { cursor: first.nextCursor } : {}),
    });
    expect(second.events).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
  });

  it("pages events that share a timestamp with no repeat and no gap, each reading differently", async () => {
    const s = setup();
    // One intake: two alerts first seen at the very same instant.
    await s.service.ingest("uptime", {
      alerts: [
        { id: "a", name: "Same", entity: "vm:101" },
        { id: "b", name: "Same", entity: "vm:102" },
        { id: "c", name: "Same", entity: "vm:103" },
      ],
    });
    const all = await s.timeline.list({ kind: "alert.fired", limit: 50 });
    expect(all.events).toHaveLength(3);
    expect(new Set(all.events.map((e) => e.at)).size).toBe(1);
    expect(new Set(all.events.map((e) => e.summary)).size).toBe(3);
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 5; i++) {
      const page = await s.timeline.list({
        kind: "alert.fired",
        limit: 1,
        ...(cursor ? { cursor } : {}),
      });
      seen.push(...page.events.map((e) => e.id));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(seen).toEqual(all.events.map((e) => e.id));
    expect(new Set(seen).size).toBe(3);
  });

  it("tells pushes of one group apart by reason, attempt and route, and a test push from a group push", async () => {
    const s = setup();
    await s.service.ingest("uptime", { alerts: [{ id: "a", name: "A", entity: "vm:101" }] });
    await s.service.idle();
    await s.service.testNotifier("phone");
    const pushes = (await s.timeline.list({ kind: "notification.sent", limit: 50 })).events;
    expect(pushes).toHaveLength(2);
    expect(new Set(pushes.map((e) => e.summary)).size).toBe(2);
    expect(pushes.map((e) => e.summary).join("|")).toMatch(/opened, attempt 1, route default/);
    expect(pushes.map((e) => e.summary).join("|")).toMatch(/test, attempt 1/);
  });
});
