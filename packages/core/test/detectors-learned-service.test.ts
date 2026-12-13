// The learned detector through the detector service (spec 130): the instance that serves it is
// recorded and shown, the rollup records only the subjects it serves, a detector is Inbox-only
// unless it sets push, and the baseline reads the same history.
import type { DetectorConfig } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createDetectorService } from "../src/app/detectors/service.js";
import { createRollupHistory } from "../src/app/history/rollup.js";
import { createHistoryRouter } from "../src/app/history/router.js";
import type { MetricsHistoryPort } from "../src/ports/metrics-history.js";
import type { MetricsSourcePort } from "../src/ports/metrics-source.js";
import { createMiniStore } from "./support/mini-store.js";

const T0 = Date.parse("2026-12-11T10:15:00.000Z");
const HOUR = 3_600_000;

const learned = (over: Record<string, unknown>): DetectorConfig =>
  ({
    kind: "learned",
    signal: "cpu",
    weeks: 4,
    dropPct: 25,
    sustain: "2h",
    minHistory: "14d",
    floorPct: 0.5,
    push: false,
    ...over,
  }) as DetectorConfig;

const flat = (name: string, kind: string, covers: string): MetricsHistoryPort => ({
  name,
  kind,
  covers: (k) => k === covers,
  series: async (_k, _s, from, to) => {
    const out = [];
    const start = Math.max(from.getTime(), Math.floor(T0 / HOUR) * HOUR - 21 * 24 * HOUR);
    for (let t = start; t < to.getTime(); t += HOUR) out.push({ hour: new Date(t), value: 20 });
    return out;
  },
});

describe("learned detector in the service", () => {
  it("records which instance serves it and says so in the view", async () => {
    const store = createMiniStore();
    const clock = () => new Date(T0);
    const router = createHistoryRouter({
      instances: [
        flat("fake-example", "fake", "vm:9002"),
        createRollupHistory({ name: "rollup-example", store, clock }),
      ],
      clock,
    });
    const service = createDetectorService({
      store,
      clock,
      detectors: [
        learned({ name: "a", entity: "vm:9002" }),
        learned({ name: "b", entity: "host:node-a" }),
      ],
      history: { router },
    });
    await service.evaluateNow();
    const views = service.views();
    expect(views.map((v) => [v.name, v.kind, v.historySource])).toEqual([
      ["a", "learned", "fake-example"],
      ["b", "learned", "rollup-example"],
    ]);
    expect(views[0]?.state).toBe("up");
    expect(views[1]?.reason).toMatch(/^History could not be read|^Collecting/);
    expect(service.pushes("a")).toBe(false);
  });

  it("pushes only when the detector says so; other kinds always push", async () => {
    const store = createMiniStore();
    const service = createDetectorService({
      store,
      clock: () => new Date(T0),
      detectors: [
        learned({ name: "quiet", entity: "vm:9002" }),
        learned({ name: "loud", entity: "vm:9002", push: true }),
        { name: "hb", kind: "heartbeat", every: "1h" },
      ],
    });
    expect([service.pushes("quiet"), service.pushes("loud"), service.pushes("hb")]).toEqual([
      false,
      true,
      true,
    ]);
  });

  it("feeds the rollup, and only for the subjects it serves", async () => {
    const store = createMiniStore();
    let t = T0;
    const clock = () => new Date(t);
    const rollup = createRollupHistory({ name: "rollup-example", store, clock });
    const router = createHistoryRouter({
      instances: [flat("fake-example", "fake", "vm:9002"), rollup],
      clock,
    });
    const metrics: MetricsSourcePort = {
      name: "beszel-example",
      kind: "stub",
      capabilities: () => ({ containers: false }),
      listHosts: async () => [
        { id: "1", name: "node-a", status: "up", cpuPct: 33, memPct: 1, diskPct: 1, at: clock() },
        { id: "2", name: "node-b", status: "up", cpuPct: 77, memPct: 1, diskPct: 1, at: clock() },
      ],
      listContainers: async () => [],
    };
    const service = createDetectorService({
      store,
      clock,
      metrics: [metrics],
      detectors: [
        learned({ name: "served", entity: "vm:9002" }),
        learned({ name: "fallback", host: "node-a" }),
      ],
      history: { router, rollup },
    });
    await service.evaluateNow();
    t += HOUR;
    await service.evaluateNow();
    const recs = (await store.query("history-point", {}, { limit: 50 })).items as unknown as {
      subject: string;
      value: number;
    }[];
    // One point per hour for the fallback subject; nothing for the VM the fake serves or for node-b.
    expect(recs.map((r) => [r.subject, r.value])).toEqual([
      ["host:node-a", 33],
      ["host:node-a", 33],
    ]);
  });

  it("serves a baseline for a learned detector and null for any other name", async () => {
    const store = createMiniStore();
    const clock = () => new Date(T0);
    const service = createDetectorService({
      store,
      clock,
      detectors: [
        learned({ name: "a", entity: "vm:9002" }),
        { name: "hb", kind: "heartbeat", every: "1h" },
      ],
      history: {
        router: createHistoryRouter({
          instances: [flat("fake-example", "fake", "vm:9002")],
          clock,
        }),
      },
      timeZone: "Europe/Berlin",
    });
    const b = await service.baseline("a");
    expect(b).toMatchObject({
      detector: "a",
      source: "fake-example",
      timeZone: "Europe/Berlin",
      signal: "cpu",
    });
    expect(b?.recent.at(-1)).toMatchObject({ value: 20, baseline: 20 });
    expect(await service.baseline("hb")).toBeNull();
    expect(await service.baseline("ghost")).toBeNull();
  });
});
