// The `rollup` metrics-history adapter (spec 130 SC2): hourly points written to the record store,
// kept in a ring of `retentionDays * 24` slots so an old point is overwritten, and read back through
// the metrics-history contract. The same contract runs over Postgres in store-postgres.
import { describe, expect, it } from "vitest";
import { createRollupHistory } from "../src/app/history/rollup.js";
import { HOUR_MS } from "../src/ports/metrics-history.js";
import { metricsHistoryContract } from "./contract/metrics-history.contract.js";
import { createMiniStore } from "./support/mini-store.js";

const T0 = Date.parse("2026-12-11T10:15:00.000Z");
const MIN = 60_000;

const setup = (retentionDays = 2) => {
  let t = T0;
  const store = createMiniStore();
  const clock = () => new Date(t);
  const rollup = createRollupHistory({ name: "rollup-example", store, clock, retentionDays });
  rollup.watch("host:node-a", "cpu");
  return {
    store,
    rollup,
    advance: (ms: number) => {
      t += ms;
    },
    clock,
  };
};

describe("rollup history", () => {
  it("averages the readings of an hour and serves completed hours", async () => {
    const s = setup();
    for (const [i, v] of [10, 20, 30].entries()) {
      await s.rollup.observe("host:node-a", "cpu", new Date(T0 + i * 5 * MIN), v);
    }
    s.advance(HOUR_MS);
    await s.rollup.observe("host:node-a", "cpu", s.clock(), 50);
    s.advance(HOUR_MS);
    const from = new Date(T0 - HOUR_MS);
    const points = await s.rollup.series(
      "host:node-a",
      "cpu",
      from,
      s.clock(),
      new Date(T0 + 9 * HOUR_MS),
    );
    expect(points.map((p) => [p.hour.toISOString(), p.value])).toEqual([
      ["2026-12-11T10:00:00.000Z", 20],
      ["2026-12-11T11:00:00.000Z", 50],
    ]);
  });

  it("records only the subjects it was told to watch", async () => {
    const s = setup();
    await s.rollup.observe("host:other", "cpu", s.clock(), 40);
    const res = await s.store.query("history-point", {}, { limit: 50 });
    expect(res.items).toEqual([]);
  });

  it("continues the same hour after a restart from the stored slot", async () => {
    const s = setup();
    await s.rollup.observe("host:node-a", "cpu", s.clock(), 10);
    const again = createRollupHistory({
      name: "rollup-example",
      store: s.store,
      clock: s.clock,
      retentionDays: 2,
    });
    again.watch("host:node-a", "cpu");
    await again.observe("host:node-a", "cpu", new Date(T0 + 20 * MIN), 30);
    // Flush by moving to the next hour.
    s.advance(HOUR_MS);
    await again.observe("host:node-a", "cpu", s.clock(), 1);
    const points = await again.series(
      "host:node-a",
      "cpu",
      new Date(T0 - HOUR_MS),
      new Date(T0 + HOUR_MS),
      new Date(T0 + 9 * HOUR_MS),
    );
    expect(points.find((p) => p.hour.toISOString() === "2026-12-11T10:00:00.000Z")?.value).toBe(20);
  });

  it("expires points: a slot is overwritten after the retention and old hours are not served", async () => {
    const s = setup(1); // 24 slots
    await s.rollup.observe("host:node-a", "cpu", s.clock(), 11);
    s.advance(HOUR_MS);
    await s.rollup.observe("host:node-a", "cpu", s.clock(), 12); // flushes 10:00
    s.advance(24 * HOUR_MS);
    await s.rollup.observe("host:node-a", "cpu", s.clock(), 13); // flushes 11:00; this hour reuses 10:00's slot
    s.advance(HOUR_MS);
    await s.rollup.observe("host:node-a", "cpu", s.clock(), 14);
    const stored = await s.store.query("history-point", {}, { limit: 100 });
    expect(stored.items.length).toBeLessThanOrEqual(24);
    const points = await s.rollup.series(
      "host:node-a",
      "cpu",
      new Date(T0 - 48 * HOUR_MS),
      s.clock(),
      new Date(T0 + 99 * HOUR_MS),
    );
    // Nothing older than a day before the clock is served.
    expect(points.every((p) => p.hour.getTime() >= s.clock().getTime() - 24 * HOUR_MS)).toBe(true);
    expect(points.some((p) => p.value === 11)).toBe(false);
  });

  it("counts Timeline events per hour once and keeps them", async () => {
    let calls = 0;
    const store = createMiniStore();
    const events = [
      new Date(T0 - 5 * HOUR_MS),
      new Date(T0 - 5 * HOUR_MS + 600_000),
      new Date(T0 - 2 * HOUR_MS),
    ];
    const rollup = createRollupHistory({
      name: "rollup-example",
      store,
      clock: () => new Date(T0),
      retentionDays: 7,
      events: async () => {
        calls++;
        return events;
      },
    });
    const from = new Date("2026-12-11T04:00:00.000Z");
    const to = new Date("2026-12-11T10:00:00.000Z");
    const deadline = new Date(T0 + 60_000);
    const first = await rollup.series("vm:9001", "events:backup.run", from, to, deadline);
    expect(first.map((p) => p.value)).toEqual([0, 2, 0, 0, 1, 0]);
    expect(first.find((p) => p.hour.toISOString() === "2026-12-11T05:00:00.000Z")?.value).toBe(2);
    const second = await rollup.series("vm:9001", "events:backup.run", from, to, deadline);
    expect(second).toEqual(first);
    expect(calls).toBe(1);
  });
});

metricsHistoryContract("metrics-history rollup over the memory store", async () => {
  const s = setup(30);
  const base = Math.floor(T0 / HOUR_MS) * HOUR_MS;
  // Eight hours of readings, flushed by reading one more hour.
  for (let h = 8; h >= 1; h--) {
    await s.rollup.observe("host:node-a", "cpu", new Date(base - h * HOUR_MS + 5 * MIN), 10 + h);
  }
  await s.rollup.observe("host:node-a", "cpu", new Date(base + 5 * MIN), 5);
  return {
    source: s.rollup,
    now: s.clock,
    fixtures: {
      subject: "host:node-a",
      signal: "cpu",
      from: new Date(base - 8 * HOUR_MS),
      to: new Date(base),
    },
    cleanup: async () => undefined,
  };
});
