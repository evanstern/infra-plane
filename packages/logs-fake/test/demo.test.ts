import { describe, expect, it } from "vitest";
import { createDemoLogs } from "../src/index.js";

const DAY = 86_400_000;
const T = new Date("2026-12-12T12:00:00.000Z");
const far = new Date(T.getTime() + 5000);

const q = (from: Date, to: Date, over = {}) => ({
  selectors: [],
  terms: [],
  excludeTerms: [],
  level: null,
  limit: 5000,
  from,
  to,
  ...over,
});

describe("demo log store", () => {
  const store = createDemoLogs({ clock: () => T });

  it("holds two days of lines on the demo hosts, containers and VMs", async () => {
    const { lines } = await store.query(q(new Date(T.getTime() - 2 * DAY), T), far);
    expect(lines.length).toBeGreaterThan(300);
    expect(lines.length).toBeLessThan(5000);
    expect(lines[0]?.at.getTime()).toBeLessThanOrEqual(T.getTime());
    expect(lines.at(-1)?.at.getTime()).toBeGreaterThan(T.getTime() - 2 * DAY);
    const containers = new Set(lines.map((l) => l.labels.container_name).filter(Boolean));
    for (const c of [
      "shop-web-1",
      "shop-worker-1",
      "shop-cache-1",
      "proxy-edge-1",
      "metrics-prom-1",
    ])
      expect(containers.has(c)).toBe(true);
    const hosts = new Set(lines.map((l) => l.labels.host));
    for (const h of ["docker-example-01", "docker-example-02", "demo-web", "demo-db"])
      expect(hosts.has(h)).toBe(true);
    const projects = new Set(lines.map((l) => l.labels.compose_project).filter(Boolean));
    expect(projects).toEqual(new Set(["shop", "proxy", "metrics"]));
  });

  it("has a pattern that appears only today", async () => {
    const today = await store.query(
      q(new Date(T.getTime() - DAY), T, { terms: ["connection refused"] }),
      far,
    );
    const before = await store.query(
      q(new Date(T.getTime() - 2 * DAY), new Date(T.getTime() - DAY), {
        terms: ["connection refused"],
      }),
      far,
    );
    expect(today.lines.length).toBeGreaterThanOrEqual(20);
    expect(before.lines).toHaveLength(0);
  });

  it("has a pattern that rises tenfold or more", async () => {
    const count = async (from: number, to: number) =>
      (
        await store.query(
          q(new Date(T.getTime() - from), new Date(T.getTime() - to), { terms: ["slow query"] }),
          far,
        )
      ).lines.length;
    const yesterday = await count(2 * DAY, DAY);
    const today = await count(DAY, 0);
    expect(yesterday).toBeGreaterThan(0);
    expect(today).toBeGreaterThanOrEqual(20);
    expect(today / yesterday).toBeGreaterThanOrEqual(10);
  });

  it("answers a 24 hour query on the shop stack with the term error", async () => {
    const r = await store.query(
      q(new Date(T.getTime() - DAY), T, {
        selectors: [[{ label: "compose_project", value: "shop" }]],
        terms: ["error"],
      }),
      far,
    );
    expect(r.lines.length).toBeGreaterThan(0);
  });

  it("states a retention and supports native queries", () => {
    expect(store.capabilities().retentionDays).toBe(30);
    expect(store.capabilities().nativeQuery).toBe(true);
  });
});
