// T012: the detector service as a check source that joins the health service (spec 059, FR-006).
import type { DetectorConfig } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { isAlertsError } from "../src/app/alerts/errors.js";
import { createAlertService } from "../src/app/alerts/service.js";
import type { HeartbeatRecord } from "../src/app/alerts/types.js";
import { createDetectorService, detectorHealthSource } from "../src/app/detectors/service.js";
import { createHealthService } from "../src/app/health.js";
import { PortError } from "../src/ports/errors.js";
import type { ContainerSample, MetricsSourcePort } from "../src/ports/metrics-source.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubNotifier, stubFormat } from "./support/stub-alerts.js";

const T0 = Date.parse("2026-12-11T10:00:00.000Z");
const MIN = 60_000;
const HOUR = 60 * MIN;

const heartbeat: DetectorConfig = {
  name: "cron-sync",
  kind: "heartbeat",
  entity: "stack:example/sync",
  every: "1h",
  grace: "15m",
  token: "uptime",
};
const freshness: DetectorConfig = {
  name: "nightly-backup",
  kind: "freshness",
  entity: "vm:105",
  event: "backup.run",
  within: "26h",
};
const activity: DetectorConfig = {
  name: "transcoder",
  kind: "activity",
  container: "media/transcoder",
  metric: "cpu",
  floorPct: 1,
  window: "30m",
};

const deadline = () => new Date(Date.now() + 5000);

const setup = (
  detectors: DetectorConfig[],
  over: {
    cpu?: number | null;
    timelineAt?: string | null;
    timelineUnreachable?: string[];
    state?: "running" | "exited";
    metricsFail?: boolean;
  } = {},
) => {
  let t = T0;
  const clock = () => new Date(t);
  const store = createMiniStore();
  const state = { cpu: over.cpu ?? 0.1, metricsFail: over.metricsFail ?? false };
  const metrics: MetricsSourcePort = {
    name: "beszel-example",
    kind: "stub",
    capabilities: () => ({ containers: true }),
    listHosts: async () => [],
    listContainers: async (): Promise<ContainerSample[]> => {
      if (state.metricsFail) throw new PortError("Unreachable", "down");
      return [
        { host: "media", name: "transcoder", cpuPct: state.cpu, memBytes: null, at: clock() },
      ];
    },
  };
  const timeline = {
    at: over.timelineAt ?? null,
    unreachable: over.timelineUnreachable ?? [],
    asked: [] as unknown[],
  };
  const service = createDetectorService({
    store,
    clock,
    detectors,
    metrics: [metrics],
    runtime: {
      hosts: () => [{ name: "media", stacks: [{ name: "app" }] }] as never,
      stack: () =>
        ({
          workloads: [
            { id: "c1", name: "transcoder", stack: "app", state: over.state ?? "running" },
          ],
        }) as never,
    },
    timeline: {
      list: async (q) => {
        timeline.asked.push(q);
        return {
          events: timeline.at ? [{ at: timeline.at }] : [],
          nextCursor: null,
          unreachable: timeline.unreachable,
        } as never;
      },
    },
  });
  return {
    service,
    store,
    state,
    timeline,
    advance: (ms: number) => {
      t += ms;
    },
    clock,
  };
};

describe("detector service as a check source", () => {
  it("is named detectors, kind detector, and lists one check per detector with the declared interval", async () => {
    const s = setup([heartbeat, freshness]);
    expect(s.service.name).toBe("detectors");
    expect(s.service.kind).toBe("detector");
    const checks = await s.service.listChecks(deadline());
    expect(checks.map((c) => [c.id, c.name, c.kind, c.intervalSec, c.group])).toEqual([
      ["cron-sync", "cron-sync", "detector", 60, null],
      ["nightly-backup", "nightly-backup", "detector", 60, null],
    ]);
  });

  it("refuses a read whose deadline has passed", async () => {
    const s = setup([heartbeat]);
    await expect(s.service.listChecks(new Date(T0 - 1))).rejects.toMatchObject({
      code: "Unreachable",
    });
  });

  it("keeps the last 50 evaluations, newest first, success meaning up", async () => {
    const s = setup([heartbeat]);
    for (let i = 0; i < 60; i++) {
      s.advance(MIN);
      await s.service.listChecks(deadline());
    }
    s.advance(MIN);
    const [c] = await s.service.listChecks(deadline());
    expect(c?.results).toHaveLength(50);
    expect(c?.results[0]?.at.getTime()).toBeGreaterThan(c?.results[1]?.at.getTime() ?? 0);
  });
});

describe("heartbeat pings", () => {
  it("stores the last ping and counts them; an up check follows", async () => {
    const s = setup([heartbeat]);
    await s.service.ping("cron-sync");
    s.advance(10 * MIN);
    await s.service.ping("cron-sync");
    const rec = await s.store.get<HeartbeatRecord>("heartbeat", "cron-sync");
    expect(rec).toMatchObject({ pings: 2, lastPingAt: new Date(T0 + 10 * MIN).toISOString() });
    await s.service.evaluateNow();
    expect(s.service.views()[0]).toMatchObject({ state: "up" });
  });

  it("goes down 1 h 15 min after the last ping", async () => {
    const s = setup([heartbeat]);
    await s.service.ping("cron-sync");
    s.advance(76 * MIN);
    await s.service.evaluateNow();
    expect(s.service.views()[0]).toMatchObject({
      name: "cron-sync",
      kind: "heartbeat",
      entity: "stack:example/sync",
      state: "down",
      reason: "No heartbeat since 2026-12-11T10:00:00.000Z",
    });
  });

  it("refuses a ping for an unknown detector or one that is not a heartbeat", async () => {
    const s = setup([heartbeat, freshness]);
    for (const name of ["ghost", "nightly-backup"]) {
      const err = await s.service.ping(name).catch((e) => e);
      expect(isAlertsError(err) && err.code).toBe("alerts.unknown_sender");
    }
    expect(s.service.heartbeatTarget("cron-sync")).toEqual({ sender: "uptime" });
    expect(s.service.heartbeatTarget("nightly-backup")).toBeNull();
  });
});

describe("freshness and activity through the service", () => {
  it("asks the Timeline for the newest event of the kind and entity", async () => {
    const s = setup([freshness], { timelineAt: new Date(T0 - 30 * HOUR).toISOString() });
    await s.service.evaluateNow();
    expect(s.timeline.asked).toEqual([{ kind: "backup.run", entity: "vm:105", limit: 1 }]);
    expect(s.service.views()[0]?.state).toBe("down");
  });

  it("is silent when the Timeline names an unreachable source", async () => {
    const s = setup([freshness], { timelineUnreachable: ["backups"] });
    await s.service.evaluateNow();
    expect(s.service.views()[0]?.state).toBe("silent");
  });

  it("samples every evaluation and reports idle once the window is full", async () => {
    const s = setup([activity]);
    await s.service.evaluateNow();
    expect(s.service.views()[0]).toMatchObject({ state: "silent" });
    for (let i = 0; i < 30; i++) {
      s.advance(MIN);
      await s.service.evaluateNow();
    }
    expect(s.service.views()[0]).toMatchObject({
      state: "down",
      reason: "Idle for 30 min (CPU below 1%)",
    });
  });

  it("is up again when the load returns, and silent when the source stops answering", async () => {
    const s = setup([activity]);
    for (let i = 0; i <= 30; i++) {
      await s.service.evaluateNow();
      s.advance(MIN);
    }
    expect(s.service.views()[0]?.state).toBe("down");
    s.state.cpu = 12;
    await s.service.evaluateNow();
    expect(s.service.views()[0]?.state).toBe("up");
    s.state.metricsFail = true;
    s.advance(MIN);
    await s.service.evaluateNow();
    expect(s.service.views()[0]?.state).toBe("silent");
  });

  it("does not call a stopped container idle", async () => {
    const s = setup([activity], { state: "exited" });
    for (let i = 0; i <= 30; i++) {
      await s.service.evaluateNow();
      s.advance(MIN);
    }
    expect(s.service.views()[0]?.state).toBe("up");
  });

  it("serves views before any evaluation as silent, with the declared parameters only", () => {
    const s = setup([activity, heartbeat]);
    expect(s.service.views()).toEqual([
      {
        name: "transcoder",
        kind: "activity",
        entity: null,
        params: { container: "media/transcoder", metric: "cpu", floorPct: 1, window: "30m" },
        state: "silent",
        since: null,
        reason: "Not evaluated yet",
      },
      {
        name: "cron-sync",
        kind: "heartbeat",
        entity: "stack:example/sync",
        params: { every: "1h", grace: "15m" },
        state: "silent",
        since: null,
        reason: "Not evaluated yet",
      },
    ]);
  });
});

describe("joining the health service", () => {
  const withHealth = async (detectors: DetectorConfig[]) => {
    const d = setup(detectors, { timelineAt: null });
    const source = detectorHealthSource(d.service, detectors);
    const health = createHealthService(source ? { checkSources: [source] } : {}, {
      clock: d.clock,
    });
    await health.refreshNow();
    return { d, health, source };
  };

  it("adds no source for a deployment with no detectors, so health behaves as before", async () => {
    const { health, source } = await withHealth([]);
    expect(source).toBeNull();
    expect(health.report().sources).toEqual([]);
    expect(health.report().checks).toEqual([]);
  });

  it("shows a failing detector as a down check of kind detector on its entity, after one evaluation", async () => {
    const { health } = await withHealth([freshness]);
    const report = health.report();
    expect(report.sources.map((x) => [x.name, x.kind, x.reachable])).toEqual([
      ["detectors", "detector", true],
    ]);
    expect(report.checks).toHaveLength(1);
    expect(report.checks[0]).toMatchObject({
      id: "detectors:nightly-backup",
      source: "detectors",
      kind: "detector",
      entity: "vm:105",
      state: "down",
    });
    expect(report.checks[0]?.last?.message).toBe("No backup.run for vm:105 recorded");
  });

  it("leaves a detector with no result silent, not up", async () => {
    const { health } = await withHealth([activity]);
    expect(health.report().checks[0]).toMatchObject({ state: "silent", entity: null });
  });

  it("flows to a group and a push like any down check", async () => {
    const { d, health } = await withHealth([freshness]);
    const notifier = createStubNotifier();
    const store = createMiniStore();
    const alerts = createAlertService({
      store,
      clock: d.clock,
      senders: [{ name: "uptime", format: stubFormat, token: "t", staleAfterMs: null }],
      notifiers: [{ port: notifier, linkBase: "https://ip.example.internal" }],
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
    });
    await alerts.evaluateNow();
    await alerts.idle();
    expect(await alerts.groups()).toMatchObject([
      { key: "vm:105", state: "open", severity: "warning" },
    ]);
    expect(notifier.sent).toHaveLength(1);
  });
});
