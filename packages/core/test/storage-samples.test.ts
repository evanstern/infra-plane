// T009: capacity samples (spec 060, research R5): one record per subject per interval under a
// deterministic id, VM disk readings from the hypervisor's disk size and the metrics source's
// disk percent, and a loop with an injectable clock and timers.
import { describe, expect, it } from "vitest";
import {
  capacityHistory,
  createSamplingLoop,
  type SubjectReading,
  sampleId,
  vmDiskReadings,
} from "../src/app/storage/samples.js";
import { createMiniStore } from "./support/mini-store.js";

const HOUR = 3_600_000;
const GB = 1_000_000_000;
const T0 = Date.parse("2026-12-01T00:10:00Z");

const setup = (readings: () => SubjectReading[]) => {
  let now = T0;
  const store = createMiniStore();
  const timers: { fn: () => void; ms: number }[] = [];
  const loop = createSamplingLoop({
    store,
    clock: () => new Date(now),
    everyMs: HOUR,
    readings,
    setTimer: (fn, ms) => {
      const t = { fn, ms };
      timers.push(t);
      return t;
    },
    clearTimer: (h) => {
      const i = timers.indexOf(h as (typeof timers)[number]);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  return { store, loop, timers, advance: (ms: number) => (now += ms) };
};

describe("sampleId", () => {
  it("is the same within an interval and differs across intervals and subjects", () => {
    const a = new Date(T0);
    const b = new Date(T0 + 20 * 60_000);
    const c = new Date(T0 + HOUR);
    expect(sampleId("share:nas-a/media", a, HOUR)).toBe(sampleId("share:nas-a/media", b, HOUR));
    expect(sampleId("share:nas-a/media", a, HOUR)).not.toBe(sampleId("share:nas-a/media", c, HOUR));
    expect(sampleId("share:nas-a/media", a, HOUR)).not.toBe(sampleId("share:nas-a/data", a, HOUR));
  });
});

describe("sampling loop", () => {
  const readings = (): SubjectReading[] => [
    { subject: "share:nas-a/media", usedBytes: 10 * GB, totalBytes: 100 * GB },
    { subject: "volume:nas-a/volume_1", usedBytes: 50 * GB, totalBytes: 800 * GB },
    { subject: "share:nas-a/none", usedBytes: null, totalBytes: 100 * GB },
    { subject: "vm:9001/disk", usedBytes: 5 * GB, totalBytes: 0 },
  ];

  it("writes one record per subject with a reading and skips the rest", async () => {
    const { store, loop } = setup(readings);
    expect(await loop.sampleNow()).toBe(2);
    const res = await store.query("capacity-sample", {}, { limit: 100 });
    expect(res.items).toHaveLength(2);
    expect(res.items[0]).toMatchObject({ version: 1 });
    expect(new Set(res.items.map((r) => r.subject))).toEqual(
      new Set(["share:nas-a/media", "volume:nas-a/volume_1"]),
    );
  });

  it("writes nothing twice in one interval, even after a restart", async () => {
    const first = setup(readings);
    await first.loop.sampleNow();
    expect(await first.loop.sampleNow()).toBe(0);
    first.advance(20 * 60_000);
    expect(await first.loop.sampleNow()).toBe(0);
    first.advance(HOUR);
    expect(await first.loop.sampleNow()).toBe(2);
    const res = await first.store.query("capacity-sample", {}, { limit: 100 });
    expect(res.items).toHaveLength(4);
  });

  it("start samples at once and re-arms a timer for the interval; stop clears it", async () => {
    const { store, loop, timers } = setup(readings);
    loop.start();
    loop.start();
    await loop.idle();
    expect((await store.query("capacity-sample", {}, { limit: 100 })).items).toHaveLength(2);
    expect(timers).toHaveLength(1);
    expect(timers[0]?.ms).toBe(HOUR);
    loop.stop();
    expect(timers).toHaveLength(0);
  });

  it("a failing reading source does not stop the loop", async () => {
    let fail = true;
    const { loop, timers } = setup(() => {
      if (fail) throw new Error("source down token=abc");
      return readings();
    });
    loop.start();
    await loop.idle();
    expect(timers).toHaveLength(1);
    fail = false;
    expect(await loop.sampleNow()).toBe(2);
  });

  it("reads the history of one subject, oldest first, inside the window", async () => {
    const { store, loop, advance } = setup(readings);
    for (let i = 0; i < 3; i++) {
      await loop.sampleNow();
      advance(HOUR);
    }
    const all = await capacityHistory(store, "share:nas-a/media", {
      from: new Date(T0 - HOUR),
      to: new Date(T0 + 10 * HOUR),
    });
    expect(all).toHaveLength(3);
    expect(all[0]?.at.getTime()).toBeLessThan(all[2]?.at.getTime() as number);
    expect(all[0]).toMatchObject({ usedBytes: 10 * GB, totalBytes: 100 * GB });
    const recent = await capacityHistory(store, "share:nas-a/media", {
      from: new Date(T0 + HOUR),
      to: new Date(T0 + 10 * HOUR),
    });
    expect(recent).toHaveLength(2);
  });
});

describe("vmDiskReadings", () => {
  const vms = [
    { ref: { node: "pve", vmid: 9001 }, disk: { used: null, max: 100 * GB } },
    { ref: { node: "pve", vmid: 9002 }, disk: { used: null, max: 50 * GB } },
    { ref: { node: "pve", vmid: 9003 }, disk: { used: null, max: 0 } },
  ];
  it("sizes from the hypervisor and uses from the metrics disk percent; a missing half gives none", () => {
    const metrics = [
      { entity: "vm:9001", diskPct: 40 },
      { entity: "vm:9003", diskPct: 10 },
      { entity: null, diskPct: 90 },
    ];
    expect(vmDiskReadings(vms, metrics)).toEqual([
      { subject: "vm:9001/disk", usedBytes: 40 * GB, totalBytes: 100 * GB },
    ]);
  });
  it("skips a VM whose metrics report no disk percent", () => {
    expect(vmDiskReadings(vms, [{ entity: "vm:9001", diskPct: null }])).toEqual([]);
  });
});
