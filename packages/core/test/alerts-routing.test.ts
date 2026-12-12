// T009: routing (R5) and the delivery queue with backoff and `notification` records.
import { describe, expect, it } from "vitest";
import { createDeliveryQueue, type DeliveryJob } from "../src/app/alerts/delivery.js";
import {
  alertGroupFingerprint,
  buildNotification,
  decideNotification,
  isSuppressed,
  matchRoute,
} from "../src/app/alerts/routing.js";
import type {
  AlertGroupRecord,
  NotificationRecord,
  RouteRuntime,
} from "../src/app/alerts/types.js";
import { PortError } from "../src/ports/errors.js";
import type { Notification, NotifierPort } from "../src/ports/notifier.js";
import { createMiniStore } from "./support/mini-store.js";

const NOW = new Date("2026-12-11T12:00:00.000Z");
const HOUR = 3_600_000;

const route = (over: Partial<RouteRuntime> = {}): RouteRuntime => ({
  name: "r",
  match: {},
  notifiers: ["phone"],
  sendResolved: false,
  repeatAfterMs: null,
  ...over,
});

const group = (over: Partial<AlertGroupRecord> = {}): AlertGroupRecord => ({
  id: "g1",
  version: 1,
  createdAt: NOW,
  key: "vm:101",
  entity: "vm:101",
  state: "open",
  severity: "warning",
  memberAlerts: [],
  memberChecks: [],
  openedAt: NOW.toISOString(),
  closedAt: null,
  lastNotifiedAt: null,
  notifiedSeverity: null,
  ...over,
});

describe("matchRoute", () => {
  const critical = route({ name: "critical", match: { severity: ["critical"] } });
  const vms = route({ name: "vms", match: { entityPrefix: ["vm:"] } });
  const fromUptime = route({ name: "uptime", match: { sender: ["uptime"] } });
  const dflt = route({ name: "default" });
  const subject = (over = {}) => ({
    severity: "warning" as const,
    entity: "vm:101" as string | null,
    senders: ["uptime"],
    ...over,
  });

  it("takes the first match in file order", () => {
    const routes = [critical, vms, dflt];
    expect(matchRoute(routes, subject({ severity: "critical" }))?.name).toBe("critical");
    expect(matchRoute(routes, subject())?.name).toBe("vms");
    expect(matchRoute(routes, subject({ entity: "stack:h/s" }))?.name).toBe("default");
  });

  it("matches an entity prefix only on a placed group, and a sender on any member's sender", () => {
    expect(matchRoute([vms], subject({ entity: null }))).toBeNull();
    expect(matchRoute([fromUptime], subject({ senders: ["other", "uptime"] }))?.name).toBe(
      "uptime",
    );
    expect(matchRoute([fromUptime], subject({ senders: ["other"] }))).toBeNull();
  });

  it("returns null with no matching route and no default", () => {
    expect(matchRoute([critical], subject())).toBeNull();
    expect(matchRoute([], subject())).toBeNull();
  });
});

describe("decideNotification", () => {
  const base = { now: NOW, defaults: { repeatAfterMs: 4 * HOUR }, suppressed: false };
  const decide = (g: AlertGroupRecord, r = route(), over = {}) =>
    decideNotification({ group: g, route: r, ...base, ...over });

  it("pushes when a group opens", () => {
    expect(decide(group())).toBe("opened");
  });

  it("does not push again for more alerts, but does when severity rises", () => {
    const pushed = group({
      lastNotifiedAt: new Date(NOW.getTime() - 60_000).toISOString(),
      notifiedSeverity: "warning",
      memberAlerts: ["a", "b", "c"],
    });
    expect(decide(pushed)).toBeNull();
    expect(decide({ ...pushed, severity: "critical" })).toBe("escalated");
    expect(decide({ ...pushed, severity: "info" })).toBeNull();
  });

  it("repeats after the route's repeatAfter, else the default, unless the Inbox hides it", () => {
    const at = (ms: number) => ({
      ...group({ notifiedSeverity: "warning" }),
      lastNotifiedAt: new Date(NOW.getTime() - ms).toISOString(),
    });
    expect(decide(at(3 * HOUR))).toBeNull();
    expect(decide(at(4 * HOUR))).toBe("repeat");
    expect(decide(at(2 * HOUR), route({ repeatAfterMs: HOUR }))).toBe("repeat");
    expect(decide(at(5 * HOUR), route(), { suppressed: true })).toBeNull();
  });

  it("still escalates a group the Inbox hides", () => {
    const g = group({
      severity: "critical",
      notifiedSeverity: "warning",
      lastNotifiedAt: NOW.toISOString(),
    });
    expect(decide(g, route(), { suppressed: true })).toBe("escalated");
  });

  it("sends resolved once, only when the route asks and the group was pushed", () => {
    const closed = group({
      state: "closed",
      closedAt: NOW.toISOString(),
      lastNotifiedAt: NOW.toISOString(),
    });
    expect(decide(closed)).toBeNull();
    expect(decide(closed, route({ sendResolved: true }))).toBe("resolved");
    expect(
      decide({ ...closed, resolvedNotifiedAt: NOW.toISOString() }, route({ sendResolved: true })),
    ).toBeNull();
    expect(decide({ ...closed, lastNotifiedAt: null }, route({ sendResolved: true }))).toBeNull();
  });
});

describe("isSuppressed", () => {
  const g = group();
  const iso = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
  it("is true for an unexpired snooze", () => {
    expect(isSuppressed(g, { kind: "snooze", until: iso(HOUR), fingerprint: "x" }, NOW)).toBe(true);
    expect(isSuppressed(g, { kind: "snooze", until: iso(-1), fingerprint: "x" }, NOW)).toBe(false);
  });
  it("is true for a dismissal on the group's current facts only", () => {
    const fp = alertGroupFingerprint(g);
    expect(isSuppressed(g, { kind: "dismiss", until: null, fingerprint: fp }, NOW)).toBe(true);
    expect(
      isSuppressed(
        { ...g, severity: "critical" },
        { kind: "dismiss", until: null, fingerprint: fp },
        NOW,
      ),
    ).toBe(false);
  });
  it("is false with no disposition or a cleared one", () => {
    expect(isSuppressed(g, undefined, NOW)).toBe(false);
    expect(isSuppressed(g, { kind: "cleared", until: null, fingerprint: "x" }, NOW)).toBe(false);
  });
});

describe("buildNotification", () => {
  const alert = (name: string, count = 1) => ({
    sender: "uptime",
    name,
    count,
    summary: "92% used",
    status: "firing" as const,
  });

  it("titles a single alert by its name and many by count and entity", () => {
    const one = buildNotification({
      group: group(),
      alerts: [alert("Disk full", 3)],
      checks: [],
      linkBase: "https://ip.example.internal",
      reason: "opened",
    });
    expect(one.title).toBe("Disk full");
    expect(one.body).toContain("x3");
    expect(one.body).toContain("vm:101");
    const many = buildNotification({
      group: group(),
      alerts: [alert("a"), alert("b")],
      checks: [{ name: "ping", state: "down" }],
      linkBase: "",
      reason: "opened",
    });
    expect(many.title).toBe("3 alerts on vm:101");
    expect(many.body).toContain("check ping is down");
  });

  it("links to the Inbox item and offers Open and Snooze; a resolved push only Open", () => {
    const n = buildNotification({
      group: group(),
      alerts: [alert("a")],
      checks: [],
      linkBase: "https://ip.example.internal",
      reason: "opened",
    });
    expect(n.url).toBe("https://ip.example.internal/inbox/alert.group%3Ag1");
    expect(n.actions.map((a) => a.label)).toEqual(["Open", "Snooze 1 h"]);
    expect(n.groupId).toBe("g1");
    expect(n.severity).toBe("warning");
    const r = buildNotification({
      group: group(),
      alerts: [alert("a")],
      checks: [],
      linkBase: "",
      reason: "resolved",
    });
    expect(r.resolved).toBe(true);
    expect(r.title).toBe("Resolved: a");
    expect(r.actions.map((a) => a.label)).toEqual(["Open"]);
  });

  it("names an unplaced group's entity as not known", () => {
    const n = buildNotification({
      group: group({ entity: null, key: "uptime/x" }),
      alerts: [alert("a"), alert("b")],
      checks: [],
      linkBase: "",
      reason: "opened",
    });
    expect(n.title).toBe("2 alerts on an entity that is not known");
  });
});

// --- Delivery queue -----------------------------------------------------------------------------

const notification = (): Notification => ({
  title: "t",
  body: "b",
  severity: "warning",
  url: "https://ip.example.internal/inbox/x",
  resolved: false,
  actions: [],
  groupId: "g1",
});

const job = (over: Partial<DeliveryJob> = {}): DeliveryJob => ({
  groupId: "g1",
  notifier: "phone",
  route: "r",
  reason: "opened",
  notification: notification(),
  ...over,
});

const fakeNotifier = (
  script: (n: number) => PortError | null,
): NotifierPort & { sends: number } => {
  const port = {
    name: "phone",
    kind: "fake",
    sends: 0,
    capabilities: () => ({ actions: true, priority: true, markdown: true }),
    send: async () => {
      port.sends += 1;
      const err = script(port.sends);
      if (err) throw err;
      return { providerId: "1" };
    },
  };
  return port;
};

const setup = (port: NotifierPort) => {
  const store = createMiniStore();
  const timers: { fn: () => void; ms: number; live: boolean }[] = [];
  const queue = createDeliveryQueue({
    store,
    clock: () => NOW,
    notifiers: new Map([[port.name, port]]),
    setTimer: (fn, ms) => {
      const t = { fn, ms, live: true };
      timers.push(t);
      return t;
    },
    clearTimer: (h) => {
      (h as { live: boolean }).live = false;
    },
  });
  const records = async () =>
    (await store.query<NotificationRecord>("notification", {}, { limit: 100 })).items.sort(
      (a, b) => a.attempt - b.attempt,
    );
  const fire = async () => {
    const t = timers.find((x) => x.live);
    if (!t) throw new Error("no timer");
    t.live = false;
    t.fn();
    await queue.idle();
  };
  return { queue, timers, records, fire };
};

describe("delivery queue", () => {
  it("returns at once and records a sent attempt", async () => {
    const port = fakeNotifier(() => null);
    const { queue, records, timers } = setup(port);
    queue.enqueue(job());
    await queue.idle();
    const [r] = await records();
    expect(r).toMatchObject({
      groupId: "g1",
      notifier: "phone",
      route: "r",
      attempt: 1,
      reason: "opened",
      outcome: "sent",
      error: null,
    });
    expect(timers).toHaveLength(0);
  });

  it("retries an unreachable notifier with 5 s, 30 s, 2 min backoff, then stops after 4 attempts", async () => {
    const port = fakeNotifier(() => new PortError("Unreachable", "down token=SECRET_tok_zq"));
    const { queue, records, timers, fire } = setup(port);
    queue.enqueue(job());
    await queue.idle();
    expect(timers.map((t) => t.ms)).toEqual([5_000]);
    await fire();
    await fire();
    await fire();
    expect(timers.map((t) => t.ms)).toEqual([5_000, 30_000, 120_000]);
    expect(port.sends).toBe(4);
    const recs = await records();
    expect(recs.map((r) => [r.attempt, r.outcome, r.error])).toEqual([
      [1, "failed", "Unreachable"],
      [2, "failed", "Unreachable"],
      [3, "failed", "Unreachable"],
      [4, "failed", "Unreachable"],
    ]);
    expect(queue.waiting()).toBe(0);
    expect(JSON.stringify(recs)).not.toContain("SECRET_tok_zq");
  });

  it("succeeds on a later attempt and stops retrying", async () => {
    const port = fakeNotifier((n) => (n < 3 ? new PortError("Unreachable", "down") : null));
    const { queue, records, fire } = setup(port);
    queue.enqueue(job());
    await queue.idle();
    await fire();
    await fire();
    expect((await records()).map((r) => r.outcome)).toEqual(["failed", "failed", "sent"]);
    expect(queue.waiting()).toBe(0);
  });

  it("does not retry a refusal (Forbidden or Invalid)", async () => {
    const port = fakeNotifier(() => new PortError("Forbidden", "bad key"));
    const { queue, records, timers } = setup(port);
    queue.enqueue(job());
    await queue.idle();
    expect(port.sends).toBe(1);
    expect(timers).toHaveLength(0);
    expect((await records())[0]).toMatchObject({ outcome: "failed", error: "Forbidden" });
  });

  it("records a failure for a notifier that is not configured and never throws", async () => {
    const { queue, records } = setup(fakeNotifier(() => null));
    queue.enqueue(job({ notifier: "ghost" }));
    await queue.idle();
    expect((await records())[0]).toMatchObject({ notifier: "ghost", outcome: "failed" });
  });

  it("cancels waiting retries on stop", async () => {
    const port = fakeNotifier(() => new PortError("Unreachable", "down"));
    const { queue, timers } = setup(port);
    queue.enqueue(job());
    await queue.idle();
    expect(queue.waiting()).toBe(1);
    queue.stop();
    expect(queue.waiting()).toBe(0);
    expect(timers[0]?.live).toBe(false);
  });
});
