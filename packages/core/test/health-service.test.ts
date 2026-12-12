// T010: the health service: poll sources, join runtime container health, last-good per source,
// report and entity views, worst state per entity rolled up to parents (spec 045).
import { describe, expect, it } from "vitest";
import { createHealthService, type HealthServiceOptions } from "../src/app/health.js";
import { createRuntimeInventoryService } from "../src/app/runtime-inventory.js";
import { isGateError } from "../src/domain/plan.js";
import type { Vm } from "../src/ports/hypervisor.js";
import type { HostSample } from "../src/ports/metrics-source.js";
import {
  createStubCheckSource,
  createStubMetricsSource,
  sourceCheck,
} from "./support/stub-health.js";
import { createStubRuntime, workload } from "./support/stub-runtime.js";

const H = "docker-example-01";
const T0 = 1_800_000_000_000;

const vm = (vmid: number, name: string): Vm =>
  ({ ref: { node: "pve-example", vmid }, name }) as unknown as Vm;

const host = (over: Partial<HostSample> & { name: string }, now: Date): HostSample => ({
  id: over.name,
  status: "up",
  cpuPct: 10,
  memPct: 20,
  diskPct: 30,
  at: now,
  ...over,
});

const setup = async (opts: { withRuntime?: boolean; vmid?: number | null } = {}) => {
  let now = T0;
  const clock = () => new Date(now);
  const rt = createStubRuntime(H, [
    workload(H, "c1", { stack: "shop", name: "shop-web-1", health: "healthy" }),
    workload(H, "c2", { stack: "shop", name: "shop-cache-1", health: "unhealthy" }),
    workload(H, "c3", { stack: "proxy", name: "proxy-edge-1", health: "starting" }),
    workload(H, "c4", { stack: "proxy", name: "proxy-log-1", logCap: { maxBytes: null } }),
    workload(H, "c5", {
      stack: "proxy",
      name: "proxy-sidecar-1",
      logCap: { maxBytes: 10_000_000 },
    }),
  ]);
  const runtime = createRuntimeInventoryService(
    [{ port: rt, vmid: opts.vmid === undefined ? 9001 : opts.vmid }],
    { clock },
  );
  const gatus = createStubCheckSource("gatus-example", [
    sourceCheck(clock(), "g_shop", H, "shop", "++++"),
    sourceCheck(clock(), "g_web", "demo-db", "dns", "--++", { kind: "dns" }),
    sourceCheck(clock(), "g_orphan", "nowhere-example", "orphan", "++++"),
  ]);
  const beszel = createStubMetricsSource("beszel-example", [
    host({ name: H, diskPct: 55 }, clock()),
    host({ name: "demo-db", diskPct: 92 }, clock()),
  ]);
  const options: HealthServiceOptions = {
    clock,
    ...(opts.withRuntime === false ? {} : { runtime }),
    vms: { snapshot: () => ({ vms: [vm(9001, "demo-web"), vm(9002, "demo-db")] }) },
  };
  const svc = createHealthService(
    { checkSources: [{ port: gatus }], metricsSources: [{ port: beszel }] },
    options,
  );
  if (opts.withRuntime !== false) await runtime.refreshNow();
  await svc.refreshNow();
  return { svc, rt, runtime, gatus, beszel, advance: (ms: number) => (now += ms), clock };
};

describe("health service", () => {
  it("is empty with no source and no runtime", async () => {
    const svc = createHealthService({}, { clock: () => new Date(T0) });
    await svc.refreshNow();
    expect(svc.report()).toEqual({ checks: [], findings: [], metrics: [], sources: [] });
  });

  it("places checks, orders worst first, and names every source", async () => {
    const { svc } = await setup();
    const r = svc.report();
    const byId = Object.fromEntries(r.checks.map((c) => [c.id, c]));
    expect(byId["gatus-example:g_shop"]).toMatchObject({
      source: "gatus-example",
      name: "shop",
      group: H,
      entity: `stack:${H}/shop`,
      state: "up",
      kind: "http",
    });
    expect(byId["gatus-example:g_web"]).toMatchObject({ entity: "vm:9002", state: "down" });
    expect(byId["gatus-example:g_orphan"]?.entity).toBeNull();
    const order = r.checks.map((c) => c.state);
    const rank = { down: 0, flapping: 1, silent: 2, up: 3 } as const;
    expect(order.map((s) => rank[s])).toEqual([...order.map((s) => rank[s])].sort((a, b) => a - b));
    expect(r.checks[0]?.state).toBe("down");
    expect(r.sources.map((s) => s.name)).toEqual([
      "gatus-example",
      "beszel-example",
      `runtime:${H}`,
    ]);
    expect(r.sources.every((s) => s.reachable && s.readAt !== null && s.error === null)).toBe(true);
    const g = byId["gatus-example:g_shop"];
    expect(g?.history).toHaveLength(4);
    expect(g?.last).toMatchObject({ success: true, durationMs: 5, message: null });
    expect(typeof g?.since).toBe("string");
  });

  it("serves a failing result's message from its failed conditions", async () => {
    const { svc } = await setup();
    const c = svc.report().checks.find((x) => x.id === "gatus-example:g_web");
    expect(c?.last).toMatchObject({ success: false, message: "[STATUS] == 200" });
  });

  it("joins runtime container health as checks, and none for a container without a healthcheck", async () => {
    const { svc } = await setup();
    const r = svc.report();
    const containers = r.checks.filter((c) => c.source === "runtime");
    expect(containers.map((c) => c.id).sort()).toEqual([
      `runtime:${H}/c1`,
      `runtime:${H}/c2`,
      `runtime:${H}/c3`,
    ]);
    const byId = Object.fromEntries(containers.map((c) => [c.id, c]));
    expect(byId[`runtime:${H}/c2`]).toMatchObject({
      kind: "container",
      name: "shop-cache-1",
      group: "shop",
      entity: `workload:${H}/c2`,
      state: "down",
      intervalSec: null,
    });
    expect(byId[`runtime:${H}/c3`]).toMatchObject({ state: "up" });
    expect(byId[`runtime:${H}/c3`]?.last?.message).toMatch(/starting/);
    expect(byId[`runtime:${H}/c1`]?.state).toBe("up");
  });

  it("raises findings: unplaced, disk pressure, uncapped logs", async () => {
    const { svc } = await setup();
    const f = svc.report().findings;
    expect(f.find((x) => x.id === "misconfigured:gatus-example:g_orphan")).toMatchObject({
      kind: "misconfigured",
      entity: null,
    });
    expect(f.find((x) => x.kind === "disk-pressure")).toMatchObject({
      severity: "critical",
      entity: "vm:9002",
    });
    expect(f.find((x) => x.kind === "logs-uncapped")).toMatchObject({
      entity: `workload:${H}/c4`,
      checkId: null,
    });
    expect(f.filter((x) => x.kind === "logs-uncapped")).toHaveLength(1);
  });

  it("serves host metrics with the entity they sit on", async () => {
    const { svc } = await setup();
    const m = svc.report().metrics;
    expect(m).toHaveLength(2);
    expect(m.find((x) => x.name === H)).toMatchObject({
      entity: "vm:9001",
      source: "beszel-example",
      status: "up",
      diskPct: 55,
    });
    expect(typeof m[0]?.at).toBe("string");
  });

  it("places a sample that names its entity there, with no placement rules (spec 106)", async () => {
    const hv = createStubMetricsSource("hypervisor-example", [
      { ...host({ name: "pve-example", diskPct: 30 }, new Date(T0)), entity: "node:pve-example" },
      { ...host({ name: "unmatched-name", diskPct: 40 }, new Date(T0)), entity: "vm:9002" },
    ]);
    const svc = createHealthService(
      { metricsSources: [{ port: hv, placement: { group: "ignore", name: "ignore" } }] },
      { clock: () => new Date(T0), vms: { snapshot: () => ({ vms: [vm(9002, "demo-db")] }) } },
    );
    await svc.refreshNow();
    const m = svc.report().metrics;
    expect(m.find((x) => x.name === "pve-example")).toMatchObject({
      entity: "node:pve-example",
      source: "hypervisor-example",
    });
    expect(m.find((x) => x.name === "unmatched-name")?.entity).toBe("vm:9002");
  });

  it("works with a runtime and no sources, and with sources and no runtime", async () => {
    const { svc } = await setup({ withRuntime: false });
    const r = svc.report();
    expect(r.checks.every((c) => c.source !== "runtime")).toBe(true);
    expect(r.sources.map((s) => s.name)).toEqual(["gatus-example", "beszel-example"]);
    // Without a runtime the host cannot be placed: placed by VM name only.
    expect(r.checks.find((c) => c.id === "gatus-example:g_shop")?.entity).toBeNull();
  });

  it("keeps the last good read of a source that fails, with its read time and a redacted error", async () => {
    const { svc, gatus, beszel, advance } = await setup();
    const firstRead = svc.report().sources[0]?.readAt;
    advance(120_000);
    gatus.failWith = "Unreachable";
    beszel.failWith = "Forbidden";
    await svc.refreshNow();
    const r = svc.report();
    const g = r.sources.find((s) => s.name === "gatus-example");
    expect(g).toMatchObject({ reachable: false, readAt: firstRead });
    expect(g?.error).toBeTruthy();
    expect(g?.error).not.toContain("abc123");
    expect(r.sources.find((s) => s.name === "beszel-example")?.error).not.toContain("hunter2");
    expect(r.checks.find((c) => c.id === "gatus-example:g_shop")?.state).toBe("up");
    expect(r.metrics).toHaveLength(2);
  });

  it("freezes an unreachable source's states at its read time instead of aging into silent", async () => {
    const { svc, gatus, advance } = await setup();
    gatus.failWith = "Unreachable";
    advance(3_600_000);
    await svc.refreshNow();
    expect(svc.report().checks.find((c) => c.id === "gatus-example:g_shop")?.state).toBe("up");
  });

  it("a live source whose monitor stops producing results goes silent as time passes", async () => {
    const { svc, advance } = await setup();
    advance(3_600_000);
    // The stub still serves the old results, which are now an hour old.
    expect(svc.report().checks.find((c) => c.id === "gatus-example:g_shop")?.state).toBe("silent");
    expect(
      svc
        .report()
        .findings.some((f) => f.kind === "silent" && f.checkId === "gatus-example:g_shop"),
    ).toBe(true);
  });

  it("a source that has never answered is named and has no checks", async () => {
    let now = T0;
    const a = createStubCheckSource("never");
    a.failWith = "Unreachable";
    const svc = createHealthService(
      { checkSources: [{ port: a }] },
      { clock: () => new Date(now) },
    );
    await svc.refreshNow();
    expect(svc.report().sources).toEqual([
      expect.objectContaining({ name: "never", reachable: false, readAt: null }),
    ]);
    now += 1;
  });

  it("an unreachable runtime host stays named, with its last good checks", async () => {
    const { svc, rt, runtime } = await setup();
    rt.failWith = "Unreachable";
    await runtime.refreshNow();
    const s = svc.report().sources.find((x) => x.name === `runtime:${H}`);
    expect(s).toMatchObject({ reachable: false });
    expect(s?.readAt).not.toBeNull();
    expect(svc.report().checks.filter((c) => c.source === "runtime")).toHaveLength(3);
  });

  it("rolls the worst state up: workload, stack, VM", async () => {
    const { svc } = await setup();
    const worst = svc.worstByEntity();
    expect(worst.get(`workload:${H}/c2`)).toBe("down");
    expect(worst.get(`stack:${H}/shop`)).toBe("down");
    expect(worst.get("vm:9001")).toBe("down");
    expect(worst.get(`workload:${H}/c1`)).toBe("up");
    expect(worst.get("vm:9002")).toBe("down");
    expect(worst.has(`stack:${H}/proxy`)).toBe(true);
    expect(worst.get(`stack:${H}/proxy`)).toBe("up");
  });

  it("a host without a VM rolls up to the host", async () => {
    const { svc } = await setup({ vmid: null });
    expect(svc.worstByEntity().get(`host:${H}`)).toBe("down");
  });

  it("entity view: the entity and its descendants, with worst", async () => {
    const { svc } = await setup();
    const e = svc.entity("vm:9001");
    expect(e.worst).toBe("down");
    expect(e.checks.map((c) => c.entity)).toContain(`workload:${H}/c2`);
    expect(e.checks.map((c) => c.entity)).toContain(`stack:${H}/shop`);
    expect(e.checks.every((c) => c.entity !== "vm:9002" && c.entity !== null)).toBe(true);
    expect(e.metrics.map((m) => m.name)).toEqual([H]);
    expect(e.findings.map((f) => f.kind)).toEqual(["logs-uncapped"]);
    expect(e.sources).toHaveLength(3);

    const stack = svc.entity(`stack:${H}/proxy`);
    expect(stack.worst).toBe("up");
    expect(stack.checks.map((c) => c.id)).toEqual([`runtime:${H}/c3`]);
  });

  it("an entity key that is well formed but unknown has no checks and no worst", async () => {
    const { svc } = await setup();
    expect(svc.entity("vm:4242")).toMatchObject({
      checks: [],
      findings: [],
      metrics: [],
      worst: null,
    });
  });

  it("a malformed entity key is health.bad_entity", async () => {
    const { svc } = await setup();
    try {
      svc.entity("not-a-key");
      expect.unreachable();
    } catch (e) {
      expect(isGateError(e) && e.code).toBe("health.bad_entity");
    }
  });

  it("report filters: by state, and findings only", async () => {
    const { svc } = await setup();
    const down = svc.report({ state: "down" });
    expect(down.checks.length).toBeGreaterThan(0);
    expect(down.checks.every((c) => c.state === "down")).toBe(true);
    expect(down.findings.length).toBe(svc.report().findings.length);
    const only = svc.report({ findingsOnly: true });
    expect(only.checks).toEqual([]);
    expect(only.metrics).toEqual([]);
    expect(only.findings.length).toBeGreaterThan(0);
    expect(only.sources).toHaveLength(3);
  });

  it("applies each source's thresholds", async () => {
    const now = new Date(T0);
    const a = createStubCheckSource("strict", [sourceCheck(now, "x", "demo-db", "dns", "-+++")]);
    const svc = createHealthService(
      { checkSources: [{ port: a, thresholds: { downAfter: 1 } }] },
      { clock: () => now, vms: { snapshot: () => ({ vms: [vm(9002, "demo-db")] }) } },
    );
    await svc.refreshNow();
    expect(svc.report().checks[0]?.state).toBe("down");
  });

  it("applies a source's placement rules and overrides", async () => {
    const now = new Date(T0);
    const a = createStubCheckSource("placed", [
      sourceCheck(now, "x", "weird", "thing", "++"),
      sourceCheck(now, "y", "demo-db", "thing", "++"),
    ]);
    const svc = createHealthService(
      {
        checkSources: [
          {
            port: a,
            placement: {
              group: "vm",
              name: "ignore",
              overrides: { "weird/thing": "node:pve-example" },
            },
          },
        ],
      },
      { clock: () => now, vms: { snapshot: () => ({ vms: [vm(9002, "demo-db")] }) } },
    );
    await svc.refreshNow();
    const by = Object.fromEntries(svc.report().checks.map((c) => [c.id, c.entity]));
    expect(by).toEqual({ "placed:x": "node:pve-example", "placed:y": "vm:9002" });
  });

  it("start polls at once and again on the interval; stop ends it; refreshNow joins a poll in flight", async () => {
    const timers: { fn: () => void; ms: number }[] = [];
    const a = createStubCheckSource("a");
    const svc = createHealthService(
      { checkSources: [{ port: a }] },
      {
        clock: () => new Date(T0),
        intervalMs: 45_000,
        setTimer: (fn, ms) => {
          timers.push({ fn, ms });
          return timers.length;
        },
        clearTimer: () => undefined,
      },
    );
    svc.start();
    svc.start();
    await Promise.all([svc.refreshNow(), svc.refreshNow()]);
    expect(a.reads).toBe(1);
    expect(timers.at(-1)?.ms).toBe(45_000);
    timers.at(-1)?.fn();
    await svc.refreshNow();
    expect(a.reads).toBe(2);
    svc.stop();
  });

  it("refuses two sources with one name", () => {
    expect(() =>
      createHealthService(
        {
          checkSources: [{ port: createStubCheckSource("x") }],
          metricsSources: [{ port: createStubMetricsSource("x") }],
        },
        { clock: () => new Date(T0) },
      ),
    ).toThrow(/duplicate/);
  });
});

describe("health service: checks that name their own entity (spec 060)", () => {
  it("uses a source's entity and also-entities instead of placement, for views and roll-up", async () => {
    const now = new Date(T0);
    const src = createStubCheckSource("storage", [
      sourceCheck(now, "mount:app-01:/mnt/media", "app-01", "mount /mnt/media", "--", {
        kind: "share",
        entity: "share:nas-a/media",
        alsoEntities: ["vm:9001"],
      }),
      sourceCheck(now, "volume:nas-a/volume_1", "nas-a", "volume 1", "++", {
        kind: "volume",
        entity: null,
        alsoEntities: ["share:nas-a/media"],
      }),
    ]);
    const svc = createHealthService(
      { checkSources: [{ port: src }] },
      {
        clock: () => now,
        vms: { snapshot: () => ({ vms: [vm(9001, "demo-web")] }) },
      },
    );
    await svc.refreshNow();
    const r = svc.report();
    const mount = r.checks.find((c) => c.id === "storage:mount:app-01:/mnt/media");
    expect(mount).toMatchObject({ entity: "share:nas-a/media", kind: "share", state: "down" });
    expect(r.checks.find((c) => c.id === "storage:volume:nas-a/volume_1")?.entity).toBeNull();
    expect(
      svc
        .entity("share:nas-a/media")
        .checks.map((c) => c.id)
        .sort(),
    ).toEqual(["storage:mount:app-01:/mnt/media", "storage:volume:nas-a/volume_1"]);
    expect(svc.entity("vm:9001").checks.map((c) => c.id)).toEqual([
      "storage:mount:app-01:/mnt/media",
    ]);
    expect(svc.entity("vm:9001").worst).toBe("down");
    const worst = svc.worstByEntity();
    expect(worst.get("share:nas-a/media")).toBe("down");
    expect(worst.get("vm:9001")).toBe("down");
  });
});
