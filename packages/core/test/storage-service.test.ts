// T010: the storage service (spec 060): instances with last-good state, mounts probed per declared
// mount, the views, sampling, and the `storage` check source that joins the health service.
import type { DeclaredMount } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createHealthService } from "../src/app/health.js";
import { capacityHistory } from "../src/app/storage/samples.js";
import { createStorageService } from "../src/app/storage/service.js";
import { isGateError } from "../src/domain/plan.js";
import type { StorageShare, StorageVolume } from "../src/ports/storage.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubMountProbe, createStubStorage } from "./support/stub-storage.js";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const GB = 1_000_000_000;
const TB = 1000 * GB;
const T0 = Date.parse("2026-12-01T00:00:00Z");
const HOST = "app-01.example.internal";

const mounts: DeclaredMount[] = [
  {
    host: HOST,
    vm: 9001,
    mountPoint: "/mnt/media",
    share: "nas-a/media",
    mode: "ro",
    probe: "ssh",
  },
  { host: HOST, vm: 9001, mountPoint: "/mnt/data", share: "nas-a/data", mode: "rw", probe: "ssh" },
];

const setup = async (over: { withMounts?: boolean } = {}) => {
  let now = T0;
  const clock = () => new Date(now);
  const store = createMiniStore();
  const vol = (used: number): StorageVolume => ({
    id: "volume_1",
    name: "Volume 1",
    status: "normal",
    totalBytes: 8 * TB,
    usedBytes: used,
    at: clock(),
  });
  const share = (name: string, used: number, quota: number | null): StorageShare => ({
    name,
    volumeId: "volume_1",
    protocols: ["nfs"],
    usedBytes: used,
    quotaBytes: quota,
    at: clock(),
  });
  const nasA = createStubStorage("nas-a", {
    volumes: [vol(3 * TB)],
    shares: [share("media", 1500 * GB, 2 * TB), share("data", 600 * GB, null)],
  });
  const nasB = createStubStorage("nas-b", {
    volumes: [{ ...vol(1 * TB), id: "volume_9", name: "Volume 9" }],
    shares: [{ ...share("backups", 900 * GB, null), volumeId: "volume_9" }],
  });
  const probe = createStubMountProbe("ssh", clock);
  // 30 days of hourly samples rising to 1500 GB of the 2 TB quota: about 40 days left.
  for (let h = 30 * 24; h >= 0; h--) {
    const at = new Date(now - h * HOUR);
    const used = 1500 * GB - (h / 24) * 12.5 * GB;
    await store.put("capacity-sample", {
      id: `seed-${h}`,
      version: 1,
      createdAt: at,
      subject: "share:nas-a/media",
      usedBytes: used,
      totalBytes: 2 * TB,
      at: at.toISOString(),
    });
  }
  const timers: { fn: () => void; ms: number }[] = [];
  let diskPct: number | null = 40;
  const svc = createStorageService({
    clock,
    store,
    instances: [nasA, nasB],
    probes: [{ port: probe, timeoutMs: 5_000 }],
    mounts: over.withMounts === false ? [] : mounts,
    vms: {
      snapshot: () => ({
        vms: [
          {
            ref: { node: "pve", vmid: 9001 },
            name: "demo-web",
            disk: { used: null, max: 100 * GB },
          },
        ],
      }),
    },
    vmMetrics: () => [{ entity: "vm:9001", diskPct }],
    intervalMs: 60_000,
    sampleEveryMs: HOUR,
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
  return {
    svc,
    store,
    nasA,
    nasB,
    probe,
    timers,
    clock,
    advance: (ms: number) => (now += ms),
    setDiskPct: (v: number | null) => (diskPct = v),
  };
};

const code = async (p: Promise<unknown>): Promise<string | null> => {
  try {
    await p;
    return null;
  } catch (e) {
    return isGateError(e) ? e.code : "other";
  }
};

describe("storage service: instances", () => {
  it("names every instance unreachable until it has been read once", async () => {
    const { svc } = await setup();
    expect(svc.instances()).toEqual([
      expect.objectContaining({ name: "nas-a", reachable: false, lastReadAt: null }),
      expect.objectContaining({ name: "nas-b", reachable: false, lastReadAt: null }),
    ]);
    expect(await svc.shares()).toEqual([]);
  });

  it("reads each instance and serves capabilities and the read time", async () => {
    const { svc } = await setup();
    await svc.refreshNow();
    const a = svc.instances().find((i) => i.name === "nas-a");
    expect(a).toMatchObject({
      kind: "stub",
      reachable: true,
      error: null,
      capabilities: { volumes: true, shares: true, quotas: true },
    });
    expect(a?.lastReadAt).toBe(new Date(T0).toISOString());
  });

  it("keeps the last good state of an unreachable instance and names the error code", async () => {
    const { svc, nasA, advance } = await setup();
    await svc.refreshNow();
    nasA.failWith = "Unreachable";
    advance(60_000);
    await svc.refreshNow();
    const a = svc.instances().find((i) => i.name === "nas-a");
    expect(a).toMatchObject({ reachable: false, error: "Unreachable" });
    expect(a?.lastReadAt).toBe(new Date(T0).toISOString());
    const shares = await svc.shares();
    expect(shares.filter((s) => s.instance === "nas-a")).toHaveLength(2);
    expect(shares.find((s) => s.key === "share:nas-a/media")?.at).toBe(new Date(T0).toISOString());
    // The other instance is unaffected.
    expect(svc.instances().find((i) => i.name === "nas-b")?.reachable).toBe(true);
  });

  it("does not put a credential in the served error", async () => {
    const { svc, nasA } = await setup();
    nasA.failWith = "Forbidden";
    await svc.refreshNow();
    expect(JSON.stringify(svc.instances())).not.toContain("hunter2");
    expect(svc.instances()[0]?.error).toBe("Forbidden");
  });
});

describe("storage service: shares, mounts and forecast", () => {
  it("joins volume, quota total, forecast and probed mounts onto each share", async () => {
    const { svc } = await setup();
    await svc.refreshNow();
    const media = (await svc.shares()).find((s) => s.key === "share:nas-a/media");
    expect(media).toMatchObject({
      instance: "nas-a",
      name: "media",
      volume: { id: "volume_1", name: "Volume 1", status: "normal" },
      protocols: ["nfs"],
      usedBytes: 1500 * GB,
      quotaBytes: 2 * TB,
      capacity: "filling",
    });
    const days = (Date.parse(media?.fillDate as string) - T0) / DAY;
    expect(days).toBeGreaterThan(38);
    expect(days).toBeLessThan(42);
    expect(media?.mounts).toEqual([
      expect.objectContaining({
        host: HOST,
        vm: 9001,
        mountPoint: "/mnt/media",
        mode: "ro",
        state: "ok",
        latencyMs: 4,
      }),
    ]);
    const data = (await svc.shares()).find((s) => s.key === "share:nas-a/data");
    expect(data?.capacity).toBe("unknown");
    expect(data?.fillDate).toBeNull();
  });

  it("reports a stale mount on its share", async () => {
    const { svc, probe } = await setup();
    probe.states.set(`${HOST}|/mnt/media`, "stale");
    await svc.refreshNow();
    const media = (await svc.shares()).find((s) => s.key === "share:nas-a/media");
    expect(media?.mounts[0]?.state).toBe("stale");
  });

  it("keeps a mount's last good state when the probe cannot read the host", async () => {
    const { svc, probe, advance } = await setup();
    probe.states.set(`${HOST}|/mnt/media`, "stale");
    await svc.refreshNow();
    probe.failWith = "Forbidden";
    advance(60_000);
    await svc.refreshNow();
    const media = (await svc.shares()).find((s) => s.key === "share:nas-a/media");
    expect(media?.mounts[0]?.state).toBe("stale");
    expect(media?.mounts[0]?.at).toBe(new Date(T0).toISOString());
    expect(svc.probes()[0]).toMatchObject({ name: "ssh", reachable: false, error: "Forbidden" });
  });

  it("serves one share's detail with its forecast points, and refuses unknown ones", async () => {
    const { svc } = await setup();
    await svc.refreshNow();
    const d = await svc.share("nas-a", "media");
    expect(d.share.key).toBe("share:nas-a/media");
    expect(d.forecast.subject).toBe("share:nas-a/media");
    expect(d.forecast.points.length).toBeGreaterThan(24);
    expect(d.forecast.state).toBe("filling");
    expect(await code(svc.share("nas-z", "media"))).toBe("storage.unknown_instance");
    expect(await code(svc.share("nas-a", "nope"))).toBe("storage.unknown_share");
    expect(await code(svc.share("nas-a", ""))).toBe("storage.bad_share");
  });

  it("serves the forecast of a share, a volume and a VM disk", async () => {
    const { svc } = await setup();
    await svc.refreshNow();
    await svc.sampleNow();
    expect((await svc.forecast("share:nas-a/media")).subject).toBe("share:nas-a/media");
    expect((await svc.forecast("volume:nas-a/volume_1")).samples).toBeGreaterThan(0);
    expect((await svc.forecast("vm:9001/disk")).subject).toBe("vm:9001/disk");
    expect(await code(svc.forecast("share:nas-a/nope"))).toBe("storage.unknown_share");
    expect(await code(svc.forecast("volume:nas-a/nope"))).toBe("storage.unknown_share");
    expect(await code(svc.forecast("vm:1/disk"))).toBe("storage.unknown_share");
    expect(await code(svc.forecast("disk"))).toBe("storage.bad_share");
    expect(await code(svc.forecast("volume:zz/volume_1"))).toBe("storage.unknown_instance");
  });

  it("is full when the live reading is at 95 percent, without any history", async () => {
    const { svc, nasB, advance } = await setup();
    nasB.shares = [
      { ...(nasB.shares[0] as StorageShare), usedBytes: 3.9 * TB, quotaBytes: 4 * TB },
    ];
    advance(1);
    await svc.refreshNow();
    const b = (await svc.shares()).find((s) => s.key === "share:nas-b/backups");
    expect(b?.capacity).toBe("full");
  });

  it("builds the report: shares, volumes and VM disks, with the instances and the read time", async () => {
    const { svc } = await setup();
    await svc.refreshNow();
    await svc.sampleNow();
    const r = await svc.report();
    expect(r.subjects.map((s) => s.key)).toEqual([
      "share:nas-a/media",
      "share:nas-a/data",
      "share:nas-b/backups",
      "volume:nas-a/volume_1",
      "volume:nas-b/volume_9",
      "vm:9001/disk",
    ]);
    const vol = r.subjects.find((s) => s.type === "volume");
    expect(vol).toMatchObject({ usedBytes: 3 * TB, totalBytes: 8 * TB, status: "normal" });
    const disk = r.subjects.find((s) => s.type === "vm-disk");
    expect(disk).toMatchObject({
      vm: 9001,
      name: "demo-web",
      usedBytes: 40 * GB,
      totalBytes: 100 * GB,
    });
    expect(r.instances).toHaveLength(2);
    expect(r.readAt).toBe(new Date(T0).toISOString());
  });
});

describe("storage service: sampling", () => {
  it("writes one sample per reachable subject per interval", async () => {
    const { svc, store, nasB, advance } = await setup();
    await svc.refreshNow();
    expect(await svc.sampleNow()).toBe(6);
    expect(await svc.sampleNow()).toBe(0);
    advance(HOUR);
    nasB.failWith = "Unreachable";
    await svc.refreshNow();
    // nas-b is unreachable: only nas-a's two shares and volume, plus the VM disk.
    expect(await svc.sampleNow()).toBe(4);
    const disk = await capacityHistory(store, "vm:9001/disk", {
      from: new Date(T0 - DAY),
      to: new Date(T0 + DAY),
    });
    expect(disk).toHaveLength(2);
  });

  it("writes no VM disk sample without a metrics percent", async () => {
    const { svc, setDiskPct } = await setup();
    setDiskPct(null);
    await svc.refreshNow();
    expect(await svc.sampleNow()).toBe(5);
  });

  it("start polls at once, re-arms the timers, and stop clears them", async () => {
    const { svc, nasA, timers } = await setup();
    svc.start();
    svc.start();
    await svc.refreshNow();
    expect(nasA.reads).toBe(1);
    expect(timers.length).toBeGreaterThanOrEqual(1);
    svc.stop();
    expect(timers).toHaveLength(0);
  });
});

describe("storage service: an instance read through File Station (spec 074)", () => {
  // What the Synology adapter gives an account outside the administrators group: a volume with a
  // size but an unknown status, and shares with neither use nor quota.
  const fileStation = async () => {
    const ctx = await setup();
    const at = ctx.clock();
    ctx.nasA.caps = { volumes: true, shares: true, quotas: false };
    ctx.nasA.volumes = [
      {
        id: "volume_1",
        name: "Volume 1",
        status: "unknown",
        totalBytes: 8 * TB,
        usedBytes: 3 * TB,
        at,
      },
    ];
    ctx.nasA.shares = ["media", "data"].map((name) => ({
      name,
      volumeId: "volume_1",
      protocols: ["other" as const],
      usedBytes: null,
      quotaBytes: null,
      at,
    }));
    await ctx.svc.refreshNow();
    return ctx;
  };

  it("lists the shares, with an unknown capacity and no fill date", async () => {
    const { svc } = await fileStation();
    expect(svc.instances().find((i) => i.name === "nas-a")).toMatchObject({
      reachable: true,
      capabilities: { quotas: false },
    });
    // `data` has no seeded history, as a share the adapter has never measured has none.
    const data = (await svc.shares()).find((s) => s.key === "share:nas-a/data");
    expect(data).toMatchObject({
      volume: { id: "volume_1", status: "unknown" },
      usedBytes: null,
      quotaBytes: null,
      capacity: "unknown",
      fillDate: null,
    });
  });

  it("samples the volume and skips the shares that have no use", async () => {
    const { svc, store } = await fileStation();
    await svc.sampleNow();
    const range = { from: new Date(T0 - DAY), to: new Date(T0 + DAY) };
    const volume = await capacityHistory(store, "volume:nas-a/volume_1", range);
    expect(volume).toHaveLength(1);
    expect(volume[0]).toMatchObject({ usedBytes: 3 * TB, totalBytes: 8 * TB });
    expect(await capacityHistory(store, "share:nas-a/data", range)).toHaveLength(0);
  });

  it("gives the unknown volume no check result, so nothing reports a fault", async () => {
    const { svc } = await fileStation();
    const checks = await svc.checkSource().listChecks(new Date(T0));
    const volume = checks.find((c) => c.id.includes("volume_1") && c.id.includes("nas-a"));
    expect(volume?.results ?? []).toHaveLength(0);
    for (const c of checks) for (const r of c.results ?? []) expect(r.success).toBe(true);
  });
});

describe("storage check source", () => {
  it("is named storage and lists one check per declared mount and per volume", async () => {
    const { svc } = await setup();
    await svc.refreshNow();
    const src = svc.checkSource();
    expect(src.name).toBe("storage");
    const checks = await src.listChecks(new Date(T0 + 10_000));
    expect(checks.map((c) => c.id)).toEqual([
      `mount:${HOST}:/mnt/media`,
      `mount:${HOST}:/mnt/data`,
      "volume:nas-a/volume_1",
      "volume:nas-b/volume_9",
    ]);
    const media = checks[0];
    expect(media).toMatchObject({
      kind: "share",
      group: HOST,
      intervalSec: 60,
      entity: "share:nas-a/media",
      alsoEntities: ["vm:9001"],
    });
    expect(media?.results[0]).toMatchObject({ success: true, durationMs: 4, error: null });
    const volume = checks[2];
    expect(volume).toMatchObject({
      kind: "volume",
      group: "nas-a",
      entity: null,
      alsoEntities: ["share:nas-a/media", "share:nas-a/data"],
    });
    expect(volume?.results[0]?.success).toBe(true);
  });

  it("fails a stale, missing or read-only mount with the reason, newest result first", async () => {
    const { svc, probe, advance } = await setup();
    await svc.refreshNow();
    probe.states.set(`${HOST}|/mnt/media`, "stale");
    advance(60_000);
    await svc.refreshNow();
    const c = (await svc.checkSource().listChecks(new Date(T0 + 70_000)))[0];
    expect(c?.results).toHaveLength(2);
    expect(c?.results[0]?.success).toBe(false);
    expect(c?.results[0]?.error).toMatch(/stale/);
    expect(c?.results[0]?.error).toContain("/mnt/media");
    expect(c?.results[1]?.success).toBe(true);
    probe.states.set(`${HOST}|/mnt/media`, "read-only");
    advance(60_000);
    await svc.refreshNow();
    const d = (await svc.checkSource().listChecks(new Date(T0 + 130_000)))[0];
    expect(d?.results[0]?.error).toMatch(/read-only/);
  });

  it("gives no result for an unreachable mount, a failing probe or an unreachable instance", async () => {
    const { svc, probe, nasA, advance } = await setup();
    await svc.refreshNow();
    probe.states.set(`${HOST}|/mnt/media`, "unreachable");
    nasA.failWith = "Unreachable";
    advance(60_000);
    await svc.refreshNow();
    let checks = await svc.checkSource().listChecks(new Date(T0 + 70_000));
    expect(checks[0]?.results).toHaveLength(1);
    expect(checks[2]?.results).toHaveLength(1);
    probe.failWith = "Forbidden";
    advance(60_000);
    await svc.refreshNow();
    checks = await svc.checkSource().listChecks(new Date(T0 + 130_000));
    expect(checks[1]?.results).toHaveLength(2);
  });

  it("fails a degraded or crashed volume and gives no result for an unknown one", async () => {
    const { svc, nasA, advance } = await setup();
    nasA.volumes = [{ ...(nasA.volumes[0] as StorageVolume), status: "degraded" }];
    await svc.refreshNow();
    const v = (await svc.checkSource().listChecks(new Date(T0)))[2];
    expect(v?.results[0]).toMatchObject({ success: false });
    expect(v?.results[0]?.error).toMatch(/degraded/);
    nasA.volumes = [{ ...(nasA.volumes[0] as StorageVolume), status: "unknown" }];
    advance(60_000);
    await svc.refreshNow();
    expect((await svc.checkSource().listChecks(new Date(T0)))[2]?.results).toHaveLength(1);
  });

  it("joins the health service: a stale mount is down on its share and on the VM", async () => {
    const { svc, probe, advance, clock } = await setup();
    const health = createHealthService(
      { checkSources: [{ port: svc.checkSource() }] },
      {
        clock,
        vms: {
          snapshot: () => ({
            vms: [{ ref: { node: "pve", vmid: 9001 }, name: "demo-web" } as never],
          }),
        },
      },
    );
    await svc.refreshNow();
    probe.states.set(`${HOST}|/mnt/media`, "stale");
    advance(60_000);
    await svc.refreshNow();
    advance(60_000);
    await svc.refreshNow();
    await health.refreshNow();
    const share = health.entity("share:nas-a/media");
    expect(share.checks.map((c) => [c.id, c.state])).toContainEqual([
      `storage:mount:${HOST}:/mnt/media`,
      "down",
    ]);
    expect(health.entity("vm:9001").worst).toBe("down");
    expect(health.entity("share:nas-a/data").checks.map((c) => c.id)).toContain(
      "storage:volume:nas-a/volume_1",
    );
  });

  it("goes silent, not down, when the host cannot be probed for long", async () => {
    const { svc, probe, advance, clock } = await setup();
    const health = createHealthService({ checkSources: [{ port: svc.checkSource() }] }, { clock });
    await svc.refreshNow();
    probe.failWith = "Unreachable";
    for (let i = 0; i < 4; i++) {
      advance(60_000);
      await svc.refreshNow();
    }
    await health.refreshNow();
    const c = health.report().checks.find((x) => x.id === `storage:mount:${HOST}:/mnt/media`);
    expect(c?.state).toBe("silent");
  });
});

describe("storage service: remount support", () => {
  it("finds a declared mount's probe and re-probes one host", async () => {
    const { svc, probe } = await setup();
    await svc.refreshNow();
    const t = svc.remountTarget(HOST, "/mnt/media");
    expect(t?.mount).toMatchObject({ share: "nas-a/media", mode: "ro" });
    expect(t?.probe).toBe(probe);
    expect(svc.remountTarget(HOST, "/mnt/other")).toBeNull();
    probe.states.set(`${HOST}|/mnt/media`, "stale");
    const re = await svc.reprobe(HOST, "/mnt/media");
    expect(re?.state).toBe("stale");
    probe.states.set(`${HOST}|/mnt/media`, "ok");
    expect((await svc.reprobe(HOST, "/mnt/media"))?.state).toBe("ok");
    const media = (await svc.shares()).find((s) => s.key === "share:nas-a/media");
    expect(media?.mounts[0]?.state).toBe("ok");
  });

  it("rejects a declared mount that names an unknown probe", async () => {
    const store = createMiniStore();
    expect(() =>
      createStorageService({
        clock: () => new Date(T0),
        store,
        instances: [],
        probes: [],
        mounts,
      }),
    ).toThrow(/probe/);
  });
});
