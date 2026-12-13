// Spec 065 T001: the `expiry` detector kind (D9). It fires for an item entering soonDays and again
// on expiry, and for a tunnel going down, once per threshold through the alert routes, and clears
// on renewal.
import type { DetectorConfig } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createAlertService } from "../src/app/alerts/service.js";
import { DETECTOR_KINDS } from "../src/app/detectors/kinds.js";
import { createDetectorService, detectorHealthSource } from "../src/app/detectors/service.js";
import { createExpiryService } from "../src/app/expiry/service.js";
import { createHealthService } from "../src/app/health.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubNotifier, stubFormat } from "./support/stub-alerts.js";
import { certItem, createStubExpiry, DAY } from "./support/stub-expiry.js";

const T0 = new Date("2026-12-12T12:00:00.000Z");
const ID = "tls-a:certificate:wiki.example.internal:443";

const setup = () => {
  let now = T0;
  const clock = () => new Date(now);
  const store = createMiniStore();
  const src = createStubExpiry(
    "tls-a",
    [certItem("tls-a", "wiki.example.internal", new Date(T0.getTime() + 20 * DAY), "vm:9001")],
    [{ id: "tls-a:tunnel:node-example", subject: "node-example", online: true, lastSeen: T0 }],
  );
  const expiry = createExpiryService({ store, clock, sources: [src], tunnelDownAfterMinutes: 30 });
  const detectors = createDetectorService({ store, clock, detectors: [], expiry });
  const source = detectorHealthSource(detectors, [], true);
  const health = createHealthService(source ? { checkSources: [source] } : {}, { clock });
  const notifier = createStubNotifier();
  const alerts = createAlertService({
    store,
    clock,
    senders: [{ name: "uptime", format: stubFormat, token: "t", staleAfterMs: null }],
    notifiers: [{ port: notifier, linkBase: "https://ip.example.internal" }],
    routes: [
      { name: "default", match: {}, notifiers: ["phone"], sendResolved: true, repeatAfterMs: null },
    ],
    health,
    detectors,
    // The route repeats a still-open alert after `repeatAfter` (an existing alert-route setting);
    // the test turns repeats off so it counts one push per threshold.
    defaults: { repeatAfterMs: 10 * 365 * DAY },
  });
  const tick = async () => {
    await expiry.collect(new Date(now.getTime() + 600_000));
    await health.refreshNow();
    await alerts.evaluateNow();
    await alerts.idle();
  };
  return {
    src,
    detectors,
    notifier,
    alerts,
    tick,
    go: (days: number) => {
      now = new Date(T0.getTime() + days * DAY);
    },
    states: async () => {
      await detectors.evaluateNow();
      return Object.fromEntries(detectors.views().map((v) => [v.name, v.state]));
    },
  };
};

describe("expiry detector kind", () => {
  it("is registered with a schema for subject and threshold", () => {
    const k = DETECTOR_KINDS.expiry;
    expect(k.kind).toBe("expiry");
    const cfg = { name: "x", kind: "expiry", subject: ID, threshold: "soon" } as const;
    expect(k.schema.parse(cfg)).toEqual(cfg);
    expect(k.schema.safeParse({ ...cfg, threshold: "later" }).success).toBe(false);
    expect(k.params(cfg as Extract<DetectorConfig, { kind: "expiry" }>)).toEqual({
      subject: ID,
      threshold: "soon",
    });
  });

  it("declares a soon and an expired detector per item and a down one per tunnel, after a reading", async () => {
    const s = setup();
    expect(await s.states()).toEqual({});
    await s.tick();
    expect(await s.states()).toEqual({
      [`expiry:${ID}:soon`]: "up",
      [`expiry:${ID}:expired`]: "up",
      "expiry:tls-a:tunnel:node-example:down": "up",
    });
    expect(s.detectors.views().find((v) => v.name.endsWith(":soon"))).toMatchObject({
      kind: "expiry",
      params: { subject: ID, threshold: "soon" },
    });
  });

  it("goes down at soonDays and again at expiry, not before", async () => {
    const s = setup();
    await s.tick();
    s.go(12);
    expect((await s.states())[`expiry:${ID}:soon`]).toBe("up"); // 8 days left
    s.go(14);
    expect(await s.states()).toMatchObject({
      [`expiry:${ID}:soon`]: "down",
      [`expiry:${ID}:expired`]: "up",
    });
    s.go(21);
    expect(await s.states()).toMatchObject({
      [`expiry:${ID}:soon`]: "down",
      [`expiry:${ID}:expired`]: "down",
    });
    expect(s.detectors.views().find((v) => v.name.endsWith(":expired"))?.reason).toContain(
      "expired at",
    );
  });

  it("clears on a renewal", async () => {
    const s = setup();
    await s.tick();
    s.go(21);
    expect((await s.states())[`expiry:${ID}:expired`]).toBe("down");
    s.src.items = [
      certItem("tls-a", "wiki.example.internal", new Date(T0.getTime() + 111 * DAY), "vm:9001"),
    ];
    await s.tick();
    expect(await s.states()).toMatchObject({
      [`expiry:${ID}:soon`]: "up",
      [`expiry:${ID}:expired`]: "up",
    });
  });

  it("goes down for a tunnel not seen for longer than the limit, and up when seen", async () => {
    const s = setup();
    s.src.tunnels = [
      {
        id: "tls-a:tunnel:node-example",
        subject: "node-example",
        online: false,
        lastSeen: new Date(T0.getTime() - 45 * 60_000),
      },
    ];
    await s.tick();
    expect((await s.states())["expiry:tls-a:tunnel:node-example:down"]).toBe("down");
    s.src.tunnels = [
      { id: "tls-a:tunnel:node-example", subject: "node-example", online: true, lastSeen: T0 },
    ];
    await s.tick();
    expect((await s.states())["expiry:tls-a:tunnel:node-example:down"]).toBe("up");
  });

  it("is silent, never up, for a subject that was never read", async () => {
    const s = setup();
    const out = await DETECTOR_KINDS.expiry.evaluate(
      { name: "x", kind: "expiry", subject: "ghost", threshold: "soon" },
      {
        now: T0,
        startedAt: T0,
        lastPing: async () => null,
        samples: () => [],
        workloadState: () => "unknown",
        timeZone: "UTC",
        history: async () => ({ ok: false, source: null, reason: "no history" }),
        expiry: async () => (
          await s.tick(),
          {
            configured: true,
            items: [],
            tunnels: [],
            sources: [],
            readAt: null,
            windows: {
              certificate: { noticeDays: 30, soonDays: 7 },
              domain: { noticeDays: 30, soonDays: 7 },
              "vpn-key": { noticeDays: 30, soonDays: 7 },
            },
            tunnelDownAfterMinutes: 30,
          }
        ),
        newestEvent: async () => ({ at: null, unreachable: false }),
      },
    );
    expect(out.state).toBe("silent");
  });
});

describe("pushes through the alert routes", () => {
  it("sends exactly one push per threshold: at soonDays, at expiry; and resolves on renewal", async () => {
    const s = setup();
    await s.tick();
    expect(s.notifier.sent).toHaveLength(0);
    s.go(14); // 6 days left
    await s.tick();
    expect(s.notifier.sent).toHaveLength(1);
    // The same threshold is not pushed again by later evaluations.
    await s.tick();
    await s.tick();
    expect(s.notifier.sent).toHaveLength(1);
    s.go(21); // expired
    await s.tick();
    expect(s.notifier.sent).toHaveLength(2);
    await s.tick();
    expect(s.notifier.sent).toHaveLength(2);
    // A renewal clears both detectors; the resolved pushes follow the route's sendResolved.
    s.src.items = [
      certItem("tls-a", "wiki.example.internal", new Date(T0.getTime() + 200 * DAY), "vm:9001"),
    ];
    await s.tick();
    const open = (await s.alerts.groups()).filter((g) => g.state === "open");
    expect(open).toEqual([]);
  });

  it("pushes once for a tunnel that goes down", async () => {
    const s = setup();
    await s.tick();
    s.src.items = [];
    s.src.tunnels = [
      {
        id: "tls-a:tunnel:node-example",
        subject: "node-example",
        online: false,
        lastSeen: new Date(T0.getTime() - 45 * 60_000),
      },
    ];
    await s.tick();
    await s.tick();
    expect(s.notifier.sent).toHaveLength(1);
  });
});
