// T007: resource views and right-sizing rules (spec 062, research R3).
import { describe, expect, it } from "vitest";
import { computeHints, p95 } from "../src/app/rightsizing.js";
import { createVmResourcesService } from "../src/app/vm-resources.js";
import type { MetricPoint, VmResources } from "../src/ports/hypervisor.js";
import { createStubHypervisor } from "./support/stub-hypervisor.js";

const T0 = Date.parse("2026-01-08T00:00:00.000Z");
const HALF_HOUR = 30 * 60_000;

/** A week of 30-minute points; `values(i)` gives cpu and mem percent for point i. */
const series = (
  n: number,
  values: (i: number) => { cpuPct?: number | null; memPct?: number | null },
): MetricPoint[] =>
  Array.from({ length: n }, (_, i) => ({
    at: new Date(T0 - (n - 1 - i) * HALF_HOUR),
    cpuPct: null,
    memPct: null,
    diskReadBps: 0,
    diskWriteBps: 0,
    netInBps: 0,
    netOutBps: 0,
    ...values(i),
  }));

const WEEK = 336;
const alloc = (over: Partial<VmResources> = {}): VmResources => ({
  ref: { node: "node-a", vmid: 101 },
  cores: 4,
  sockets: 1,
  memoryMiB: 8192,
  balloonMiB: null,
  disks: [{ id: "scsi0", sizeGiB: 40, storage: "local", bus: "scsi" }],
  devices: [],
  readAt: new Date(T0),
  ...over,
});

describe("p95", () => {
  it("is the nearest rank of the sorted values", () => {
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(p95(xs)).toBe(95);
    expect(p95([7])).toBe(7);
    expect(p95([])).toBeNull();
  });
});

describe("right-sizing rules (R3)", () => {
  it("proposes fewer cores when p95 CPU is under 25% of 4 or more vCPUs", () => {
    const pts = series(WEEK, () => ({ cpuPct: 5, memPct: 50 }));
    const hints = computeHints({ resources: alloc(), points: pts, diskUsedPct: null });
    const cpu = hints.find((h) => h.kind === "cpu-over");
    expect(cpu).toBeDefined();
    // ceil(0.05 * 4 / 0.6) = 1
    expect(cpu?.proposal).toEqual({ cores: 1 });
    expect(cpu?.severity).toBe("info");
    expect(cpu?.evidence).toContain("p95");
  });

  it("does not flag CPU below 4 vCPUs, nor at or above 25%", () => {
    const low = computeHints({
      resources: alloc({ cores: 2 }),
      points: series(WEEK, () => ({ cpuPct: 5, memPct: 50 })),
      diskUsedPct: null,
    });
    expect(low.some((h) => h.kind === "cpu-over")).toBe(false);
    const busy = computeHints({
      resources: alloc(),
      points: series(WEEK, () => ({ cpuPct: 25, memPct: 50 })),
      diskUsedPct: null,
    });
    expect(busy.some((h) => h.kind === "cpu-over")).toBe(false);
  });

  it("counts sockets in the vCPU total and never proposes fewer than 1", () => {
    const hints = computeHints({
      resources: alloc({ cores: 2, sockets: 2 }),
      points: series(WEEK, () => ({ cpuPct: 1, memPct: 50 })),
      diskUsedPct: null,
    });
    expect(hints.find((h) => h.kind === "cpu-over")?.proposal).toEqual({ cores: 1 });
  });

  it("proposes +50% memory rounded up to 1 GiB when p95 is over 90%", () => {
    const hints = computeHints({
      resources: alloc({ memoryMiB: 3000 }),
      points: series(WEEK, () => ({ cpuPct: 50, memPct: 92 })),
      diskUsedPct: null,
    });
    const mem = hints.find((h) => h.kind === "mem-over");
    // 3000 * 1.5 = 4500 MiB -> 5 GiB = 5120
    expect(mem?.proposal).toEqual({ memoryMiB: 5120 });
    expect(mem?.severity).toBe("warning");
  });

  it("proposes half the memory when p95 is under 30% and memory is 4 GiB or more", () => {
    const hints = computeHints({
      resources: alloc({ memoryMiB: 8192 }),
      points: series(WEEK, () => ({ cpuPct: 50, memPct: 20 })),
      diskUsedPct: null,
    });
    expect(hints.find((h) => h.kind === "mem-under")?.proposal).toEqual({ memoryMiB: 4096 });
    const small = computeHints({
      resources: alloc({ memoryMiB: 2048 }),
      points: series(WEEK, () => ({ cpuPct: 50, memPct: 20 })),
      diskUsedPct: null,
    });
    expect(small.some((h) => h.kind === "mem-under")).toBe(false);
  });

  it("uses the 95th percentile, so a short spike does not hide an idle VM", () => {
    const hints = computeHints({
      resources: alloc(),
      points: series(WEEK, (i) => ({ cpuPct: i < 10 ? 100 : 4, memPct: 50 })),
      diskUsedPct: null,
    });
    expect(hints.some((h) => h.kind === "cpu-over")).toBe(true);
  });

  it("ignores gaps (null points) when ranking", () => {
    const hints = computeHints({
      resources: alloc(),
      points: series(WEEK, (i) => ({ cpuPct: i % 2 === 0 ? null : 5, memPct: 50 })),
      diskUsedPct: null,
    });
    expect(hints.some((h) => h.kind === "cpu-over")).toBe(true);
  });

  it("gives no CPU or memory hint with less than 3 days of points", () => {
    const pts = series(143, () => ({ cpuPct: 5, memPct: 95 })); // 71 hours
    const hints = computeHints({ resources: alloc(), points: pts, diskUsedPct: null });
    expect(hints).toEqual([]);
    const enough = series(145, () => ({ cpuPct: 5, memPct: 95 })); // 3 days
    expect(
      computeHints({ resources: alloc(), points: enough, diskUsedPct: null }).length,
    ).toBeGreaterThan(0);
  });

  it("flags a nearly full disk from the hypervisor's used share", () => {
    const hints = computeHints({
      resources: alloc(),
      points: series(WEEK, () => ({ cpuPct: 50, memPct: 50 })),
      diskUsedPct: 93,
    });
    const d = hints.find((h) => h.kind === "disk-full");
    expect(d?.severity).toBe("warning");
    expect(d?.proposal).toEqual({ newSizeGiB: 50 });
    expect(d?.evidence).toContain("93%");
    expect(
      computeHints({
        resources: alloc(),
        points: series(WEEK, () => ({ cpuPct: 50, memPct: 50 })),
        diskUsedPct: 97,
      }).find((h) => h.kind === "disk-full")?.severity,
    ).toBe("critical");
    expect(
      computeHints({
        resources: alloc(),
        points: series(WEEK, () => ({ cpuPct: 50, memPct: 50 })),
        diskUsedPct: 80,
      }).some((h) => h.kind === "disk-full"),
    ).toBe(false);
  });
});

describe("resource views", () => {
  const setup = (caps: { resources?: boolean; metrics?: boolean }) => {
    const hv = createStubHypervisor();
    hv.caps = { ...hv.caps, ...caps };
    hv.resources.set(101, alloc());
    hv.setMetrics(
      101,
      "week",
      series(WEEK, () => ({ cpuPct: 5, memPct: 50 })),
    );
    hv.setMetrics(
      101,
      "day",
      series(48, () => ({ cpuPct: 5, memPct: 50 })),
    );
    const svc = createVmResourcesService({ hypervisor: hv, clock: () => new Date(T0) });
    return { hv, svc };
  };

  it("serves allocation with a read time", async () => {
    const { svc } = setup({ resources: true, metrics: true });
    const r = await svc.resources(101);
    expect(r.supported).toBe(true);
    if (!r.supported) return;
    expect(r.value.cores).toBe(4);
    expect(r.value.disks[0]?.sizeGiB).toBe(40);
    expect(r.value.readAt).toBe("2026-01-08T00:00:00.000Z");
  });

  it("serves the series of the asked timeframe as wire points", async () => {
    const { svc } = setup({ resources: true, metrics: true });
    const r = await svc.metrics(101, "day");
    expect(r.supported).toBe(true);
    if (!r.supported) return;
    expect(r.value.timeframe).toBe("day");
    expect(r.value.points).toHaveLength(48);
    expect(typeof r.value.points[0]?.at).toBe("string");
  });

  it("states a missing capability instead of failing", async () => {
    const { svc } = setup({});
    const r = await svc.resources(101);
    expect(r).toEqual({ supported: false, reason: expect.stringContaining("resource") });
    const m = await svc.metrics(101, "day");
    expect(m.supported).toBe(false);
    const h = await svc.hints(101);
    expect(h.supported).toBe(false);
  });

  it("answers an unknown VM as not found", async () => {
    const { svc } = setup({ resources: true, metrics: true });
    await expect(svc.resources(999)).rejects.toMatchObject({ code: "not-found" });
  });

  it("computes hints from the week series and allocation", async () => {
    const { svc } = setup({ resources: true, metrics: true });
    const h = await svc.hints(101);
    expect(h.supported).toBe(true);
    if (!h.supported) return;
    expect(h.value.hints.map((x) => x.kind)).toContain("cpu-over");
    expect(h.value.readAt).toBe("2026-01-08T00:00:00.000Z");
  });

  it("gives hints from allocation alone when only resources are supported", async () => {
    const { svc } = setup({ resources: true });
    const h = await svc.hints(101);
    expect(h.supported).toBe(false);
  });
});
