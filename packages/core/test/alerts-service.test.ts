// T010: the alert service: intake, dedupe, grouping, stale resolution, check folding, routing and
// the evaluation loop, against the in-memory store and an injected clock.
import { describe, expect, it } from "vitest";
import { isAlertsError } from "../src/app/alerts/errors.js";
import { alertGroupFingerprint } from "../src/app/alerts/routing.js";
import { createAlertService } from "../src/app/alerts/service.js";
import type {
  AlertGroupRecord,
  AlertRecord,
  NotificationRecord,
  RouteRuntime,
} from "../src/app/alerts/types.js";
import { createMiniStore } from "./support/mini-store.js";
import {
  createStubHealth,
  createStubNotifier,
  downCheck,
  stubFormat,
} from "./support/stub-alerts.js";

const T0 = Date.parse("2026-12-11T10:00:00.000Z");
const MIN = 60_000;
const HOUR = 3_600_000;

const route = (over: Partial<RouteRuntime> = {}): RouteRuntime => ({
  name: "default",
  match: {},
  notifiers: ["phone"],
  sendResolved: false,
  repeatAfterMs: null,
  ...over,
});

const setup = (
  over: {
    routes?: RouteRuntime[];
    health?: ReturnType<typeof createStubHealth>;
    senders?: { staleAfterMs?: number | null }[];
    detectors?: { views: () => never[]; pushes?: (name: string) => boolean };
  } = {},
) => {
  let t = T0;
  const store = createMiniStore();
  const notifier = createStubNotifier();
  const timers: { fn: () => void; ms: number; live: boolean }[] = [];
  let n = 0;
  const service = createAlertService({
    store,
    clock: () => new Date(t),
    senders: [
      {
        name: "uptime",
        format: stubFormat,
        token: "secret-token-example",
        staleAfterMs: over.senders?.[0]?.staleAfterMs ?? null,
      },
      { name: "cron", format: stubFormat, token: "other-token-example", staleAfterMs: null },
    ],
    notifiers: [{ port: notifier, linkBase: "https://ip.example.internal" }],
    routes: over.routes ?? [route()],
    ...(over.health ? { health: over.health } : {}),
    ...(over.detectors ? { detectors: over.detectors } : {}),
    newId: () => `g${++n}`,
    setTimer: (fn, ms) => {
      const h = { fn, ms, live: true };
      timers.push(h);
      return h;
    },
    clearTimer: (h) => {
      (h as { live: boolean }).live = false;
    },
    delivery: {
      setTimer: () => ({}),
      clearTimer: () => undefined,
    },
  });
  const post = (alerts: object[], sender = "uptime") => service.ingest(sender, { alerts });
  const alerts = async () => (await store.query<AlertRecord>("alert", {}, { limit: 100 })).items;
  const groups = async () =>
    (await store.query<AlertGroupRecord>("alert-group", {}, { limit: 100 })).items;
  const notifications = async () =>
    (await store.query<NotificationRecord>("notification", {}, { limit: 100 })).items;
  return {
    service,
    store,
    notifier,
    timers,
    post,
    alerts,
    groups,
    notifications,
    advance: (ms: number) => {
      t += ms;
    },
  };
};

const disk = { id: "disk-full", name: "Disk almost full", severity: "critical", entity: "vm:101" };

describe("intake", () => {
  it("accepts a firing alert, answers with its fingerprint and group, and opens one group", async () => {
    const s = setup();
    const res = await s.post([disk]);
    const [a] = await s.alerts();
    const [g] = await s.groups();
    expect(res.accepted).toEqual([{ fingerprint: "disk-full", groupId: g?.id }]);
    expect(a).toMatchObject({
      fingerprint: "uptime:disk-full",
      id: "uptime:disk-full:1",
      status: "firing",
      count: 1,
      entity: "vm:101",
      sender: "uptime",
      resolution: null,
    });
    expect(g).toMatchObject({ key: "vm:101", state: "open", severity: "critical" });
  });

  it("dedupes: the same fingerprint three times is one alert with count 3, then resolves", async () => {
    const s = setup();
    await s.post([disk]);
    s.advance(MIN);
    await s.post([disk]);
    s.advance(MIN);
    await s.post([disk]);
    expect((await s.alerts()).map((a) => [a.count, a.lastSeen])).toEqual([
      [3, new Date(T0 + 2 * MIN).toISOString()],
    ]);
    s.advance(MIN);
    await s.post([{ ...disk, status: "resolved" }]);
    const [a] = await s.alerts();
    const [g] = await s.groups();
    expect(a).toMatchObject({ status: "resolved", resolution: "sender" });
    expect(a?.resolvedAt).toBe(new Date(T0 + 3 * MIN).toISOString());
    expect(g).toMatchObject({ state: "closed", closedAt: a?.resolvedAt });
  });

  it("ignores a resolved payload for an alert that is not open", async () => {
    const s = setup();
    const res = await s.post([{ ...disk, status: "resolved" }]);
    expect(res.accepted).toEqual([{ fingerprint: "disk-full", groupId: "" }]);
    expect(await s.alerts()).toEqual([]);
  });

  it("reopens a resolved fingerprint as a new alert record with a new count suffix", async () => {
    const s = setup();
    await s.post([disk]);
    await s.post([{ ...disk, status: "resolved" }]);
    await s.post([disk]);
    const all = (await s.alerts()).map((a) => [a.id, a.status]).sort();
    expect(all).toEqual([
      ["uptime:disk-full:1", "resolved"],
      ["uptime:disk-full:2", "firing"],
    ]);
    expect((await s.groups()).map((g) => g.state).sort()).toEqual(["closed", "open"]);
  });

  it("keeps senders apart even when their fingerprints match", async () => {
    const s = setup();
    await s.post([disk], "uptime");
    await s.post([disk], "cron");
    expect((await s.alerts()).map((a) => a.fingerprint).sort()).toEqual([
      "cron:disk-full",
      "uptime:disk-full",
    ]);
    expect(await s.groups()).toHaveLength(1);
  });

  it("refuses an unknown sender and a bad payload, storing nothing", async () => {
    const s = setup();
    const unknown = await s.service.ingest("nobody", { alerts: [] }).catch((e) => e);
    expect(isAlertsError(unknown) && unknown.code).toBe("alerts.unknown_sender");
    const bad = await s.service.ingest("uptime", { alerts: "x" }).catch((e) => e);
    expect(isAlertsError(bad) && bad.code).toBe("alerts.bad_payload");
    expect(isAlertsError(bad) && bad.message).toContain("alerts");
    expect(await s.alerts()).toEqual([]);
    expect(await s.groups()).toEqual([]);
  });

  it("checks tokens in constant time against the sender's own token", () => {
    const s = setup();
    expect(s.service.authenticate("uptime", "secret-token-example")).toBe(true);
    expect(s.service.authenticate("uptime", "other-token-example")).toBe(false);
    expect(s.service.authenticate("uptime", "")).toBe(false);
    expect(s.service.authenticate("uptime", null)).toBe(false);
    expect(() => s.service.authenticate("nobody", "x")).toThrow();
  });

  it("answers while the notifier hangs, and never blocks on it", async () => {
    const s = setup();
    s.notifier.hang = true;
    const res = await s.post([disk]);
    expect(res.accepted).toHaveLength(1);
  });
});

describe("grouping", () => {
  it("puts two alerts on one entity in one group; severity is the max", async () => {
    const s = setup();
    await s.post([
      { id: "a", name: "A", severity: "info", entity: "vm:101" },
      { id: "b", name: "B", severity: "warning", entity: "vm:101" },
    ]);
    const [g] = await s.groups();
    expect(await s.groups()).toHaveLength(1);
    expect(g?.memberAlerts).toHaveLength(2);
    expect(g?.severity).toBe("warning");
  });

  it("keeps a VM and a stack on it as two groups", async () => {
    const s = setup();
    await s.post([
      { id: "a", name: "A", entity: "vm:101" },
      { id: "b", name: "B", entity: "stack:example/shop" },
    ]);
    expect((await s.groups()).map((g) => g.key).sort()).toEqual(["stack:example/shop", "vm:101"]);
  });

  it("groups an unplaced alert by sender and name, and says nothing is invented", async () => {
    const s = setup();
    await s.post([
      { id: "a", name: "Disk", labels: { instance: "ghost-example:9100" } },
      { id: "b", name: "Disk" },
      { id: "c", name: "Other" },
    ]);
    expect((await s.groups()).map((g) => [g.key, g.entity]).sort()).toEqual([
      ["uptime/Disk", null],
      ["uptime/Other", null],
    ]);
  });

  it("closes the group only when its last alert closes", async () => {
    const s = setup();
    await s.post([
      { id: "a", name: "A", entity: "vm:101" },
      { id: "b", name: "B", entity: "vm:101" },
    ]);
    await s.post([{ id: "a", name: "A", status: "resolved" }]);
    expect((await s.groups())[0]?.state).toBe("open");
    await s.post([{ id: "b", name: "B", status: "resolved" }]);
    expect((await s.groups())[0]?.state).toBe("closed");
  });

  it("lowers the group severity when its worst alert closes", async () => {
    const s = setup();
    await s.post([
      { id: "a", name: "A", severity: "critical", entity: "vm:101" },
      { id: "b", name: "B", severity: "info", entity: "vm:101" },
    ]);
    await s.post([{ id: "a", name: "A", status: "resolved" }]);
    expect((await s.groups())[0]?.severity).toBe("info");
  });
});

describe("stale resolution", () => {
  it("resolves an alert not repeated within staleAfter (default 2 h) as stale", async () => {
    const s = setup();
    await s.post([disk]);
    s.advance(2 * HOUR - MIN);
    await s.service.evaluateNow();
    expect((await s.alerts())[0]?.status).toBe("firing");
    s.advance(2 * MIN);
    await s.service.evaluateNow();
    const [a] = await s.alerts();
    expect(a).toMatchObject({ status: "resolved", resolution: "stale" });
    expect((await s.groups())[0]?.state).toBe("closed");
  });

  it("uses the sender's own staleAfter", async () => {
    const s = setup({ senders: [{ staleAfterMs: 10 * MIN }] });
    await s.post([disk]);
    s.advance(11 * MIN);
    await s.service.evaluateNow();
    expect((await s.alerts())[0]?.resolution).toBe("stale");
  });
});

describe("routing through the service", () => {
  it("pushes once when a group opens, with the item's link; repeats and extra alerts stay quiet", async () => {
    const s = setup();
    await s.post([disk]);
    await s.service.idle();
    expect(s.notifier.sent).toHaveLength(1);
    const [g] = await s.groups();
    expect(s.notifier.sent[0]?.url).toBe(
      `https://ip.example.internal/inbox/alert.group%3A${g?.id}`,
    );
    expect(s.notifier.sent[0]?.severity).toBe("critical");
    s.advance(MIN);
    await s.post([disk, { id: "other", name: "Other", severity: "info", entity: "vm:101" }]);
    await s.service.idle();
    expect(s.notifier.sent).toHaveLength(1);
    expect((await s.notifications()).map((n) => [n.reason, n.outcome])).toEqual([
      ["opened", "sent"],
    ]);
  });

  it("pushes again when severity rises", async () => {
    const s = setup();
    await s.post([{ id: "a", name: "A", severity: "warning", entity: "vm:101" }]);
    await s.post([{ id: "b", name: "B", severity: "critical", entity: "vm:101" }]);
    await s.service.idle();
    expect((await s.notifications()).map((n) => n.reason).sort()).toEqual(["escalated", "opened"]);
  });

  it("pushes a repeat after repeatAfter, but not for a snoozed group", async () => {
    const s = setup();
    await s.post([disk]);
    await s.service.idle();
    s.advance(4 * HOUR + MIN);
    await s.post([disk]); // keeps it from going stale
    await s.service.idle();
    expect((await s.notifications()).map((n) => n.reason).sort()).toEqual(["opened", "repeat"]);

    const q = setup();
    await q.post([disk]);
    await q.service.idle();
    const [g] = await q.groups();
    q.store.seed("inbox-disposition", {
      id: `alert.group:${g?.id}`,
      version: 1,
      createdAt: new Date(T0),
      itemId: `alert.group:${g?.id}`,
      kind: "snooze",
      reason: "later",
      until: new Date(T0 + 10 * HOUR).toISOString(),
      fingerprint: g ? alertGroupFingerprint(g) : "",
      actor: { kind: "system" },
      at: new Date(T0).toISOString(),
    });
    q.advance(4 * HOUR + MIN);
    await q.post([disk]);
    await q.service.idle();
    expect(q.notifier.sent).toHaveLength(1);
  });

  it("sends resolved when the route asks, once", async () => {
    const s = setup({ routes: [route({ sendResolved: true })] });
    await s.post([disk]);
    await s.post([{ ...disk, status: "resolved" }]);
    await s.service.evaluateNow();
    await s.service.idle();
    expect(s.notifier.sent.map((n) => n.resolved)).toEqual([false, true]);
  });

  it("pushes nothing when no route matches; the group still exists", async () => {
    const s = setup({ routes: [route({ match: { severity: ["info"] } })] });
    await s.post([disk]);
    await s.service.idle();
    expect(s.notifier.sent).toEqual([]);
    expect(await s.groups()).toHaveLength(1);
  });

  it("records failed attempts for an unreachable notifier and keeps intake working", async () => {
    const s = setup();
    s.notifier.failWith = "Unreachable";
    await s.post([disk]);
    await s.service.idle();
    expect((await s.notifications()).map((n) => [n.outcome, n.error])).toEqual([
      ["failed", "Unreachable"],
    ]);
    await s.post([{ id: "x", name: "X", entity: "vm:202" }]);
    expect(await s.groups()).toHaveLength(2);
  });
});

describe("down checks (health)", () => {
  it("joins a down check on an entity with an open group; leaves when it recovers", async () => {
    const health = createStubHealth([downCheck("ping", "vm:101")]);
    const s = setup({ health });
    await s.post([disk]);
    await s.service.evaluateNow();
    expect((await s.groups())[0]?.memberChecks).toEqual(["gatus:ping"]);
    health.checks = [];
    await s.service.evaluateNow();
    expect((await s.groups())[0]?.memberChecks).toEqual([]);
  });

  it("does not open a group for a down monitor check alone", async () => {
    const s = setup({ health: createStubHealth([downCheck("ping", "vm:101")]) });
    await s.service.evaluateNow();
    expect(await s.groups()).toEqual([]);
  });

  it("keeps a group open while a member check is down after its alerts resolve, and rates it critical", async () => {
    const health = createStubHealth([downCheck("ping", "vm:101")]);
    const s = setup({ health });
    await s.post([{ id: "a", name: "A", severity: "info", entity: "vm:101" }]);
    await s.service.evaluateNow();
    await s.post([{ id: "a", name: "A", status: "resolved" }]);
    let [g] = await s.groups();
    expect(g).toMatchObject({ state: "open", severity: "critical" });
    health.checks = [];
    await s.service.evaluateNow();
    [g] = await s.groups();
    expect(g?.state).toBe("closed");
  });

  it("opens a group for a down detector check, pushes once, and closes it on recovery", async () => {
    const health = createStubHealth([downCheck("nightly", "vm:105", "detectors")]);
    const s = setup({ health, routes: [route({ sendResolved: true })] });
    await s.service.evaluateNow();
    await s.service.evaluateNow();
    await s.service.idle();
    const [g] = await s.groups();
    expect(await s.groups()).toHaveLength(1);
    expect(g).toMatchObject({
      key: "vm:105",
      source: "detector",
      severity: "warning",
      memberChecks: ["detectors:nightly"],
      memberAlerts: [],
    });
    expect(s.notifier.sent).toHaveLength(1);
    expect(s.notifier.sent[0]?.title).toBe("Check nightly");
    health.checks = [];
    await s.service.evaluateNow();
    await s.service.idle();
    expect((await s.groups())[0]?.state).toBe("closed");
    expect(s.notifier.sent.map((n) => n.resolved)).toEqual([false, true]);
  });

  it("makes the group and the Inbox item for an Inbox-only detector but pushes nothing (spec 130 R5)", async () => {
    const health = createStubHealth([downCheck("learned-quiet", "vm:9002", "detectors")]);
    const s = setup({
      health,
      routes: [route({ sendResolved: true })],
      detectors: { views: () => [], pushes: (name) => name !== "learned-quiet" },
    });
    await s.service.evaluateNow();
    await s.service.evaluateNow();
    await s.service.idle();
    const groups = await s.groups();
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ source: "detector", state: "open" });
    expect(s.notifier.sent).toEqual([]);
    // Recovery closes the group and still pushes nothing, not even a resolved one.
    health.checks = [];
    await s.service.evaluateNow();
    await s.service.idle();
    expect((await s.groups())[0]?.state).toBe("closed");
    expect(s.notifier.sent).toEqual([]);
  });

  it("pushes a learned detector's group when the detector sets push (spec 130 R5)", async () => {
    const health = createStubHealth([downCheck("learned-loud", "vm:9002", "detectors")]);
    const s = setup({
      health,
      detectors: { views: () => [], pushes: () => true },
    });
    await s.service.evaluateNow();
    await s.service.idle();
    expect(s.notifier.sent).toHaveLength(1);
    expect(s.notifier.sent[0]?.title).toBe("Check learned-loud");
  });

  it("groups a detector with no entity under detectors/<name>", async () => {
    const health = createStubHealth([downCheck("cron", null, "detectors")]);
    const s = setup({ health });
    await s.service.evaluateNow();
    expect((await s.groups())[0]).toMatchObject({ key: "detectors/cron", entity: null });
  });
});

describe("evaluation loop", () => {
  it("evaluates at once on start and again every evaluateEvery, until stopped", async () => {
    const s = setup();
    await s.post([disk]);
    s.service.start();
    await s.service.evaluateNow();
    expect(s.timers.filter((t) => t.live).map((t) => t.ms)).toEqual([60_000]);
    s.advance(3 * HOUR);
    const t = s.timers.find((x) => x.live);
    if (t) t.live = false;
    t?.fn();
    await s.service.evaluateNow();
    expect((await s.alerts())[0]?.resolution).toBe("stale");
    expect(s.timers.filter((x) => x.live)).toHaveLength(1);
    s.service.stop();
    expect(s.timers.filter((x) => x.live)).toHaveLength(0);
  });
});

describe("views and test send", () => {
  it("serves a group with its alerts, checks, route and last delivery per notifier", async () => {
    const health = createStubHealth([downCheck("ping", "vm:101")]);
    const s = setup({ health, routes: [route({ name: "everything" })] });
    await s.post([disk]);
    await s.service.evaluateNow();
    await s.service.idle();
    const [g] = await s.groups();
    const view = await s.service.group(g?.id ?? "");
    expect(view).toMatchObject({
      key: "vm:101",
      entity: "vm:101",
      state: "open",
      severity: "critical",
      route: "everything",
    });
    expect(view.alerts[0]).toMatchObject({ sender: "uptime", name: "Disk almost full", count: 1 });
    expect(view.checks).toEqual([{ id: "gatus:ping", name: "ping", state: "down" }]);
    expect(view.deliveries).toEqual([
      { notifier: "phone", outcome: "sent", at: new Date(T0).toISOString() },
    ]);
  });

  it("lists groups by state and entity, newest first, and refuses an unknown group", async () => {
    const s = setup();
    await s.post([{ id: "a", name: "A", entity: "vm:101" }]);
    s.advance(MIN);
    await s.post([{ id: "b", name: "B", entity: "vm:202" }]);
    await s.post([{ id: "b", name: "B", status: "resolved" }]);
    expect((await s.service.groups()).map((g) => g.key)).toEqual(["vm:202", "vm:101"]);
    expect((await s.service.groups({ state: "open" })).map((g) => g.key)).toEqual(["vm:101"]);
    expect((await s.service.groups({ entity: "vm:202" })).map((g) => g.state)).toEqual(["closed"]);
    const err = await s.service.group("missing").catch((e) => e);
    expect(isAlertsError(err) && err.code).toBe("alerts.unknown_group");
  });

  it("serves the settings view without a secret", async () => {
    const s = setup({ routes: [route({ repeatAfterMs: 12 * HOUR })] });
    await s.post([disk]);
    await s.service.idle();
    const v = await s.service.settings();
    expect(v.notifiers).toEqual([
      {
        name: "phone",
        kind: "stub",
        capabilities: { actions: true, priority: true, markdown: true },
        lastDelivery: { outcome: "sent", at: new Date(T0).toISOString() },
      },
    ]);
    expect(v.routes[0]).toMatchObject({ name: "default", repeatAfter: "12h", sendResolved: false });
    expect(v.senders.find((x) => x.name === "uptime")).toEqual({
      name: "uptime",
      format: "generic",
      lastAlertAt: new Date(T0).toISOString(),
    });
    expect(v.senders.find((x) => x.name === "cron")?.lastAlertAt).toBeNull();
    expect(v.defaults).toEqual({
      groupWindow: "5m",
      staleAfter: "2h",
      repeatAfter: "4h",
      evaluateEvery: "1m",
    });
    expect(JSON.stringify(v)).not.toContain("token-example");
  });

  it("sends one test push and records it; reports a failure without throwing", async () => {
    const s = setup();
    expect(await s.service.testNotifier("phone")).toEqual({ outcome: "sent", error: null });
    s.notifier.failWith = "Forbidden";
    expect(await s.service.testNotifier("phone")).toEqual({
      outcome: "failed",
      error: "Forbidden",
    });
    expect((await s.notifications()).map((n) => [n.reason, n.outcome])).toEqual([
      ["test", "sent"],
      ["test", "failed"],
    ]);
    const err = await s.service.testNotifier("ghost").catch((e) => e);
    expect(isAlertsError(err) && err.code).toBe("alerts.unknown_notifier");
  });
});
