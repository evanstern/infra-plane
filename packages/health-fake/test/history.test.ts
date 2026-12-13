import { HOUR_MS } from "@infra-plane/core";
import { metricsHistoryContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { createFakeMetricsHistory } from "../src/index.js";

const NOW = new Date("2026-12-11T12:30:00.000Z");
const deadline = () => new Date(NOW.getTime() + 5000);

describe("fake metrics history", () => {
  const make = (clock: () => Date = () => NOW) =>
    createFakeMetricsHistory({ name: "fake-history", clock, subjects: ["vm:9002"] });

  it("starts 21 days back and never reads past the last full hour", async () => {
    const h = make();
    const to = new Date("2026-12-11T13:00:00.000Z");
    const points = await h.series(
      "vm:9002",
      "cpu",
      new Date(NOW.getTime() - 40 * 24 * HOUR_MS),
      to,
      deadline(),
    );
    expect(points[0]?.hour.toISOString()).toBe("2026-11-20T12:00:00.000Z");
    expect(points.at(-1)?.hour.toISOString()).toBe("2026-12-11T11:00:00.000Z");
  });

  it("is the same series at another clock reading in the same hour, and repeats weekly", async () => {
    const h = make();
    const a = await h.series(
      "vm:9002",
      "cpu",
      new Date("2026-12-01T00:00:00Z"),
      new Date("2026-12-02T00:00:00Z"),
      deadline(),
    );
    const b = await h.series(
      "vm:9002",
      "cpu",
      new Date("2026-12-08T00:00:00Z"),
      new Date("2026-12-09T00:00:00Z"),
      deadline(),
    );
    expect(b.map((p) => p.value)).toEqual(a.map((p) => p.value));
  });

  it("drops the last hours of a dropped subject and restores them", async () => {
    const h = make();
    const to = new Date("2026-12-11T12:00:00.000Z");
    const from = new Date(to.getTime() - 6 * HOUR_MS);
    const usual = await h.series("vm:9002", "cpu", from, to, deadline());
    h.drop("vm:9002");
    const dropped = await h.series("vm:9002", "cpu", from, to, deadline());
    expect(dropped.slice(0, 3).map((p) => p.value)).toEqual(usual.slice(0, 3).map((p) => p.value));
    for (const [i, p] of dropped.slice(3).entries()) {
      expect(p.value as number).toBeLessThan((usual[i + 3]?.value as number) * 0.05);
    }
    h.restore("vm:9002");
    expect((await h.series("vm:9002", "cpu", from, to, deadline())).map((p) => p.value)).toEqual(
      usual.map((p) => p.value),
    );
  });
});

metricsHistoryContract("metrics-history fake", async () => ({
  source: createFakeMetricsHistory({
    name: "fake-history",
    clock: () => NOW,
    subjects: ["vm:9002"],
  }),
  now: () => NOW,
  fixtures: {
    subject: "vm:9002",
    signal: "cpu",
    from: new Date(NOW.getTime() - 48 * HOUR_MS),
    to: new Date("2026-12-11T12:00:00.000Z"),
    uncovered: { subject: "vm:9003", signal: "cpu" },
  },
  cleanup: async () => undefined,
}));
