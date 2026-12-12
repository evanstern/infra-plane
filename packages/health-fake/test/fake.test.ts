import { describe, expect, it } from "vitest";
import { createDemoHealth, createFakeCheckSource, createFakeMetricsSource } from "../src/index.js";

const T = new Date("2026-12-11T12:00:00.000Z");
const D = new Date(T.getTime() + 5000);

describe("fake check source", () => {
  const make = () =>
    createFakeCheckSource({
      name: "checks-example",
      clock: () => T,
      checks: [{ id: "a", group: "g", name: "a", intervalSec: 60, pattern: "+-+" }],
    });

  it("derives results from the pattern, newest first, one interval apart", async () => {
    const [c] = await make().listChecks(new Date(T.getTime() + 5000));
    expect(c?.results.map((r) => r.success)).toEqual([true, false, true]);
    const t = c?.results.map((r) => r.at.getTime()) ?? [];
    expect((t[0] ?? 0) - (t[1] ?? 0)).toBe(60_000);
    expect((c?.results[0]?.at.getTime() ?? 0) <= T.getTime()).toBe(true);
  });

  it("setPattern replaces the results; push adds one at the front", async () => {
    const s = make();
    s.setPattern("a", "----");
    expect((await s.listChecks(D))[0]?.results.every((r) => !r.success)).toBe(true);
    s.push("a", { success: true });
    expect((await s.listChecks(D))[0]?.results[0]?.success).toBe(true);
    expect((await s.listChecks(D))[0]?.results).toHaveLength(5);
  });

  it("silence freezes the latest result in the past; unsilence restores it", async () => {
    const s = make();
    s.silence("a", { minutes: 30 });
    const quiet = (await s.listChecks(D))[0]?.results[0]?.at.getTime() ?? 0;
    expect(T.getTime() - quiet).toBeGreaterThanOrEqual(30 * 60_000);
    s.unsilence("a");
    const live = (await s.listChecks(D))[0]?.results[0]?.at.getTime() ?? 0;
    expect(T.getTime() - live).toBeLessThan(60_000);
  });

  it("unknown ids throw NotFound on control calls", () => {
    expect(() => make().setPattern("zzz", "+")).toThrow(/zzz/);
  });
});

describe("fake metrics source", () => {
  it("setDisk, setStatus and unreachable change what is read", async () => {
    const m = createFakeMetricsSource({
      name: "metrics-example",
      clock: () => T,
      hosts: [{ id: "h", name: "n", cpuPct: 1, memPct: 2, diskPct: 3 }],
    });
    m.setDisk("h", 91);
    m.setStatus("h", "paused");
    const [h] = await m.listHosts(new Date(T.getTime() + 1000));
    expect(h?.diskPct).toBe(91);
    expect(h?.status).toBe("paused");
    expect(h?.at).toEqual(T);
    m.setUnreachable(true);
    await expect(m.listHosts(new Date(T.getTime() + 1000))).rejects.toMatchObject({
      code: "Unreachable",
    });
  });
});

describe("demo data", () => {
  it("places checks and hosts on the demo runtime hosts and the fake VMs", async () => {
    const demo = createDemoHealth({ clock: () => T });
    const deadline = new Date(T.getTime() + 5000);
    const checks = await demo.checks.listChecks(deadline);
    const groups = new Set(checks.map((c) => c.group));
    expect(groups.has("docker-example-01")).toBe(true);
    expect(groups.has("docker-example-02")).toBe(true);
    expect(groups.has("demo-web")).toBe(true);
    expect(checks.some((c) => c.group === "nowhere-example")).toBe(true);
    const hosts = await demo.metrics.listHosts(deadline);
    expect(hosts.map((h) => h.name)).toEqual(
      expect.arrayContaining(["docker-example-01", "docker-example-02", "demo-web", "demo-db"]),
    );
    expect(hosts.some((h) => (h.diskPct ?? 0) >= 80)).toBe(true);
    const containers = await demo.metrics.listContainers(deadline);
    expect(containers.some((c) => c.name === "shop-web-1")).toBe(true);
    // The state mix the report needs: a failing run, a flapping run, a silent check, a never-failing one.
    const byName = Object.fromEntries(checks.map((c) => [c.name, c]));
    expect(byName.cache?.results.slice(0, 2).every((r) => !r.success)).toBe(true);
    expect(
      byName.scratch && T.getTime() - (byName.scratch.results[0]?.at.getTime() ?? 0),
    ).toBeGreaterThan(15 * 60_000);
    expect(byName.legacy?.results.every((r) => r.success)).toBe(true);
  });
});
