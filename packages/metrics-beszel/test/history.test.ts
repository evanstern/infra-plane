// The `beszel` metrics-history adapter over the fixture server (spec 130 SC2): stats records of
// the finer and the coarser types become hourly means, and the shared contract holds.
import { HOUR_MS, PortError } from "@infra-plane/core";
import { metricsHistoryContract } from "@infra-plane/core/test/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBeszelMetricsHistory } from "../src/index.js";
import {
  type BeszelFixture,
  FIXTURE_IDENTITY,
  FIXTURE_PASSWORD,
  type FxStatsRecord,
  startBeszelFixture,
} from "./fixtures/beszel-fixture-server.js";
import { closedPort } from "./ports.js";

const NOW = new Date("2026-12-11T12:30:00.000Z");
const pb = (ms: number): string => new Date(ms).toISOString().replace("T", " ");
const SYSTEM = "sys000000000001";

/** Eight-hour records for 30 days (cpu 10), two-hour ones for 7 days (cpu 20), 1m for the last 30 minutes (cpu 50). */
const seedHistory = (): FxStatsRecord[] => {
  const rows: FxStatsRecord[] = [];
  const base = Math.floor(NOW.getTime() / HOUR_MS) * HOUR_MS;
  for (let t = base - 30 * 24 * HOUR_MS; t <= base; t += 8 * HOUR_MS) {
    rows.push({
      collection: "system_stats",
      system: SYSTEM,
      type: "480m",
      created: pb(t),
      stats: { cpu: 10 },
    });
  }
  for (let t = base - 7 * 24 * HOUR_MS; t <= base; t += 2 * HOUR_MS) {
    rows.push({
      collection: "system_stats",
      system: SYSTEM,
      type: "120m",
      created: pb(t),
      stats: { cpu: 20 },
    });
  }
  for (let m = 1; m <= 30; m++) {
    rows.push({
      collection: "system_stats",
      system: SYSTEM,
      type: "1m",
      created: pb(NOW.getTime() - m * 60_000),
      stats: { cpu: 50 },
    });
  }
  for (let t = base - 24 * HOUR_MS; t <= base; t += 20 * 60_000) {
    rows.push({
      collection: "container_stats",
      system: SYSTEM,
      type: "20m",
      created: pb(t),
      stats: [
        { n: "shop-web-1", c: 8, m: 100 },
        { n: "shop-cache-1", c: 1, m: 20 },
      ],
    });
  }
  return rows;
};

const make = (url: string, password = FIXTURE_PASSWORD) =>
  createBeszelMetricsHistory({
    name: "beszel-example",
    baseUrl: url,
    identity: FIXTURE_IDENTITY,
    password,
    clock: () => NOW,
  });

describe("beszel history", () => {
  let fx: BeszelFixture;
  beforeAll(async () => {
    fx = await startBeszelFixture({ history: seedHistory() });
  });
  afterAll(async () => {
    await fx.close();
  });
  const deadline = () => new Date(NOW.getTime() + 5000);

  it("covers hosts and containers for cpu only", () => {
    const h = make(fx.url);
    expect(h.covers("host:docker-example-01", "cpu")).toBe(true);
    expect(h.covers("container:docker-example-01/shop-web-1", "cpu")).toBe(true);
    expect(h.covers("vm:9001", "cpu")).toBe(false);
    expect(h.covers("host:docker-example-01", "events:backup.run")).toBe(false);
  });

  it("reads the coarse types for old weeks and the finest for the last hour", async () => {
    const h = make(fx.url);
    const to = new Date("2026-12-11T12:00:00.000Z");
    const from = new Date(to.getTime() - 14 * 24 * HOUR_MS);
    const points = await h.series("host:docker-example-01", "cpu", from, to, deadline());
    const byHour = new Map(points.map((p) => [p.hour.toISOString(), p.value]));
    // Ten days back only the 480m records reach: the mean is theirs.
    expect(byHour.get("2026-12-01T06:00:00.000Z")).toBe(10);
    // Three days back the 120m records win over the 480m ones.
    expect(byHour.get("2026-12-08T06:00:00.000Z")).toBe(20);
    // The 1m records (cpu 50) cover only a minute of the hour before the clock, so the 120m record rules it.
    expect(byHour.get("2026-12-11T11:00:00.000Z")).toBe(20);
    expect(points[0]?.hour.getTime()).toBeGreaterThanOrEqual(from.getTime());
    expect(points.at(-1)?.hour.getTime()).toBeLessThan(to.getTime());
  });

  it("reads one container's cpu from container_stats", async () => {
    const h = make(fx.url);
    const to = new Date("2026-12-11T12:00:00.000Z");
    const points = await h.series(
      "container:docker-example-01/shop-web-1",
      "cpu",
      new Date(to.getTime() - 6 * HOUR_MS),
      to,
      deadline(),
    );
    expect(points.length).toBeGreaterThanOrEqual(5);
    expect(points.every((p) => p.value === 8)).toBe(true);
  });

  it("says NotFound for a host Beszel does not have", async () => {
    const err = await make(fx.url)
      .series("host:ghost", "cpu", new Date(NOW.getTime() - 5 * HOUR_MS), NOW, deadline())
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PortError);
    expect((err as PortError).code).toBe("NotFound");
  });

  it("never puts the password in an error", async () => {
    const err = await make(fx.url, "wrong-password")
      .series(
        "host:docker-example-01",
        "cpu",
        new Date(NOW.getTime() - 5 * HOUR_MS),
        NOW,
        deadline(),
      )
      .catch((e: unknown) => e);
    expect((err as PortError).code).toBe("Forbidden");
    expect(String((err as Error).message)).not.toContain("wrong-password");
  });
});

metricsHistoryContract("metrics-history beszel over the PocketBase fixture", async () => {
  const fx = await startBeszelFixture({ history: seedHistory() });
  const dead = await closedPort();
  const to = new Date("2026-12-11T12:00:00.000Z");
  return {
    source: make(fx.url),
    now: () => NOW,
    fixtures: {
      subject: "host:docker-example-01",
      signal: "cpu",
      from: new Date(to.getTime() - 14 * 24 * HOUR_MS),
      to,
      uncovered: { subject: "vm:9001", signal: "cpu" },
      unknown: "host:ghost",
    },
    unreachable: () =>
      createBeszelMetricsHistory({
        name: "beszel-example",
        baseUrl: `http://127.0.0.1:${dead}`,
        identity: FIXTURE_IDENTITY,
        password: FIXTURE_PASSWORD,
        clock: () => NOW,
      }),
    cleanup: () => fx.close(),
  };
});
