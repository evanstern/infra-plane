import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeHypervisor, type FakeSeed, startFakeControl } from "../src/index.js";

const done = async (hv: ReturnType<typeof createFakeHypervisor>, task: string) => {
  for (;;) {
    const s = await hv.taskStatus(task);
    if (s.status !== "running") return s;
    await new Promise((r) => setTimeout(r, 2));
  }
};

describe("fake hypervisor", () => {
  it("lists only the four demo QEMU VMs, hiding the template and the container", async () => {
    const hv = createFakeHypervisor();
    const vms = await hv.listVms();
    expect(vms.map((v) => v.name).sort()).toEqual(["demo-ci", "demo-db", "demo-off", "demo-web"]);
    expect(await hv.getVm({ node: "node-a", vmid: 9100 })).toBeNull();
    expect(await hv.getVm({ node: "node-b", vmid: 9101 })).toBeNull();
    expect((await hv.listNodes()).map((n) => n.name)).toEqual(["node-a", "node-b"]);
  });

  it("snapshot() is the JSON a task case grades: listed VMs by id, power state and snapshots (spec 170)", async () => {
    const hv = createFakeHypervisor({ taskDelayMs: 2 });
    expect(hv.fake).toBe(true);
    const before = hv.snapshot();
    expect(before.vms.map((v) => [v.vmid, v.name, v.status])).toEqual([
      [9001, "demo-web", "running"],
      [9002, "demo-db", "running"],
      [9003, "demo-ci", "running"],
      [9004, "demo-off", "stopped"],
    ]);
    expect(before.vms[0]?.snapshots).toEqual([]);
    const ref = { node: "node-a", vmid: 9001 };
    await done(
      hv,
      await hv.createSnapshot(ref, { name: "before", description: "d", includeMemory: false }),
    );
    await done(hv, await hv.shutdown({ node: "node-a", vmid: 9002 }, {}));
    const after = hv.snapshot();
    expect(after.vms[0]?.snapshots).toEqual([
      { name: "before", description: "d", includesMemory: false },
    ]);
    expect(after.vms[1]?.status).toBe("stopped");
    // Plain JSON: nothing a pointer cannot read, nothing a test cannot compare.
    expect(JSON.parse(JSON.stringify(after))).toEqual(after);
    // The earlier snapshot is a copy, not a view.
    expect(before.vms[0]?.snapshots).toEqual([]);
  });

  it("changes configDigest on snapshot operations but not on power actions", async () => {
    const hv = createFakeHypervisor({ taskDelayMs: 2 });
    const ref = { node: "node-a", vmid: 9001 };
    const d0 = (await hv.getVm(ref))?.configDigest;
    expect(d0).toBeTruthy();
    await done(hv, await hv.reboot(ref, {}));
    expect((await hv.getVm(ref))?.configDigest).toBe(d0);
    await done(
      hv,
      await hv.createSnapshot(ref, { name: "snap1", description: "", includeMemory: false }),
    );
    const d1 = (await hv.getVm(ref))?.configDigest;
    expect(d1).not.toBe(d0);
    await done(hv, await hv.rollback(ref, { name: "snap1" }));
    expect((await hv.getVm(ref))?.configDigest).not.toBe(d1);
  });

  it("reports duplicate snapshots as Invalid at precheck and Conflict at create", async () => {
    const hv = createFakeHypervisor({ taskDelayMs: 2 });
    const ref = { node: "node-a", vmid: 9001 };
    const opts = { name: "dup", description: "", includeMemory: false };
    await done(hv, await hv.createSnapshot(ref, opts));
    const pre = await hv.precheck(ref, { kind: "snapshot.create", ...opts });
    expect(pre.ok).toBe(false);
    await expect(hv.createSnapshot(ref, opts)).rejects.toMatchObject({ code: "Conflict" });
    expect(new PortError("Conflict", "x")).toBeInstanceOf(Error);
  });

  it("failNext fails the next task once and leaves state unchanged", async () => {
    const hv = createFakeHypervisor({ taskDelayMs: 2 });
    const ref = { node: "node-b", vmid: 9004 };
    hv.failNext("start", "boom");
    expect(await done(hv, await hv.start(ref))).toEqual({ status: "failed", exitMessage: "boom" });
    expect((await hv.getVm(ref))?.status).toBe("stopped");
    expect((await done(hv, await hv.start(ref))).status).toBe("ok");
  });

  it("control server stops and starts a VM out of band", async () => {
    const hv = createFakeHypervisor();
    const ctl = await startFakeControl(hv, 0);
    try {
      const url = `http://127.0.0.1:${ctl.port}`;
      expect((await fetch(`${url}/vms/demo-db/stop`, { method: "POST" })).status).toBe(204);
      expect((await hv.getVm({ node: "node-a", vmid: 9002 }))?.status).toBe("stopped");
      expect((await fetch(`${url}/vms/demo-db/start`, { method: "POST" })).status).toBe(204);
      expect((await hv.getVm({ node: "node-a", vmid: 9002 }))?.status).toBe("running");
      expect((await fetch(`${url}/vms/nope/stop`, { method: "POST" })).status).toBe(404);
    } finally {
      await ctl.close();
    }
  });
});

describe("fake backups (spec 030)", () => {
  const ref = { node: "node-a", vmid: 9001 };
  const backup = { storage: "backups", mode: "snapshot", compress: "zstd" } as const;

  it("seeds a failed verification, a failed run and an orphaned backup", async () => {
    const hv = createFakeHypervisor();
    const all = await hv.listBackups();
    expect(all.some((b) => b.verification === "failed")).toBe(true);
    expect(all.some((b) => b.outcome === "failed")).toBe(true);
    const inventory = new Set((await hv.listVms()).map((v) => v.ref.vmid));
    expect(all.some((b) => !inventory.has(b.vmid))).toBe(true);
  });

  it("records the compression mode on the backup it creates (spec 107)", async () => {
    const hv = createFakeHypervisor({ taskDelayMs: 2 });
    await done(hv, await hv.backup(ref, { ...backup, compress: "gzip" }));
    const mine = (await hv.listBackups()).filter((b) => b.vmid === ref.vmid && b.compress);
    expect(mine.map((b) => b.compress)).toEqual(["gzip"]);
  });

  it("appends a backup when the task finishes and honours failNext", async () => {
    const hv = createFakeHypervisor({ taskDelayMs: 2 });
    const before = (await hv.listBackups()).length;
    expect((await done(hv, await hv.backup(ref, backup))).status).toBe("ok");
    expect((await hv.listBackups()).length).toBe(before + 1);

    hv.failNext("backup", "no space");
    const failed = await done(hv, await hv.backup(ref, backup));
    expect(failed.exitMessage).toBe("no space");
    expect((await hv.listBackups()).length).toBe(before + 1);
  });

  it("refuses an unknown storage and a locked VM, and can be made unreachable", async () => {
    const hv = createFakeHypervisor();
    const pre = (storage: string) =>
      hv.precheck(ref, { kind: "vm.backup", storage, mode: "snapshot", compress: "zstd" });
    expect((await pre("nope")).ok).toBe(false);
    hv.setLock(9001, "backup");
    expect((await pre("backups")).ok).toBe(false);
    hv.setBackupsUnreachable(true);
    await expect(hv.listBackups()).rejects.toMatchObject({ code: "Unreachable" });
    hv.setBackupsUnreachable(false);
    expect((await hv.listBackups()).length).toBeGreaterThan(0);
  });

  it("control server toggles unreachable with POST and DELETE", async () => {
    const hv = createFakeHypervisor();
    const control = await startFakeControl(hv, 0);
    try {
      const url = `http://127.0.0.1:${control.port}/backups/unreachable`;
      expect((await fetch(url, { method: "POST" })).status).toBe(204);
      await expect(hv.listBackups()).rejects.toMatchObject({ code: "Unreachable" });
      expect((await fetch(url, { method: "DELETE" })).status).toBe(204);
      expect((await hv.listBackups()).length).toBeGreaterThan(0);
      expect((await fetch(url)).status).toBe(405);
    } finally {
      await control.close();
    }
  });
});

describe("fake hypervisor: resources, metrics, resize and console (spec 062)", () => {
  const web = { node: "node-a", vmid: 9001 };
  const db = { node: "node-a", vmid: 9002 };
  const ci = { node: "node-b", vmid: 9003 };
  const off = { node: "node-b", vmid: 9004 };
  const p95 = (xs: number[]): number => {
    const sorted = [...xs].sort((a, b) => a - b);
    return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
  };

  it("declares all four capabilities", () => {
    const caps = createFakeHypervisor().capabilities();
    expect([caps.resources, caps.metrics, caps.resizeDisk, caps.console]).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });

  it("reports allocation derived from the seed, with a passthrough GPU on demo-ci", async () => {
    const hv = createFakeHypervisor();
    const res = await hv.vmResources?.(db);
    expect(res?.cores).toBe(4);
    expect(res?.memoryMiB).toBe(8192);
    expect(res?.disks).toEqual([
      { id: "scsi0", sizeGiB: 100, storage: "local-example", bus: "scsi" },
    ]);
    const gpu = (await hv.vmResources?.(ci))?.devices.find((d) => d.kind === "gpu");
    expect(gpu?.id).toBe("hostpci0");
  });

  it("serves a week of 30-minute history: db over-allocated on CPU, ci starved of memory", async () => {
    const hv = createFakeHypervisor();
    const dbWeek = await hv.vmMetrics?.(db, "week");
    expect(dbWeek?.points.length).toBe(336);
    const cpu = (dbWeek?.points ?? []).map((p) => p.cpuPct ?? 0);
    expect(p95(cpu)).toBeLessThan(25);
    const ciMem = ((await hv.vmMetrics?.(ci, "week"))?.points ?? []).map((p) => p.memPct ?? 0);
    expect(p95(ciMem)).toBeGreaterThan(90);
    const webMem = ((await hv.vmMetrics?.(web, "week"))?.points ?? []).map((p) => p.memPct ?? 0);
    expect(p95(webMem)).toBeLessThan(90);
    expect((await hv.vmMetrics?.(web, "hour"))?.points.length).toBe(60);
    expect((await hv.vmMetrics?.(web, "day"))?.points.length).toBe(48);
  });

  it("grows a disk, refuses a shrink and records the digest change", async () => {
    const hv = createFakeHypervisor({ taskDelayMs: 2 });
    const d0 = (await hv.getVm(web))?.configDigest;
    await done(hv, (await hv.resizeDisk?.(web, "scsi0", 24)) ?? "");
    expect((await hv.vmResources?.(web))?.disks[0]?.sizeGiB).toBe(24);
    expect((await hv.getVm(web))?.disk.max).toBe(24 * 1024 ** 3);
    expect((await hv.getVm(web))?.configDigest).not.toBe(d0);
    await expect(hv.resizeDisk?.(web, "scsi0", 24)).rejects.toMatchObject({ code: "Invalid" });
    await expect(hv.resizeDisk?.(web, "scsi9", 30)).rejects.toMatchObject({ code: "NotFound" });
    hv.failNext("resizeDisk", "no space");
    const failed = await done(hv, (await hv.resizeDisk?.(web, "scsi0", 30)) ?? "");
    expect(failed.status).toBe("failed");
  });

  it("serves an RFB greeting over an in-process duplex and records client frames", async () => {
    const hv = createFakeHypervisor();
    const handle = await hv.openConsole?.(web);
    const stream = await handle?.connect();
    const frames: string[] = [];
    stream?.onMessage((d) => frames.push(new TextDecoder().decode(d)));
    await new Promise((r) => setTimeout(r, 10));
    expect(frames[0]).toBe("RFB 003.008\n");
    stream?.send(new TextEncoder().encode("RFB 003.008\n"));
    await new Promise((r) => setTimeout(r, 10));
    expect(hv.consoleFrames(9001).length).toBe(1);
    expect(frames[1]).toBe("\u0001\u0001");
    stream?.send(Uint8Array.of(1));
    await new Promise((r) => setTimeout(r, 10));
    expect(frames[2]).toBe("\u0000\u0000\u0000\u0000");
    expect(hv.openConsoles()).toBe(1);
    await handle?.close();
    expect(hv.openConsoles()).toBe(0);
  });

  it("answers ClientInit with a ServerInit and the first update request with one raw frame", async () => {
    const hv = createFakeHypervisor();
    const handle = await hv.openConsole?.(web);
    const stream = await handle?.connect();
    const frames: Uint8Array[] = [];
    stream?.onMessage((d) => frames.push(d));
    const tick = () => new Promise((r) => setTimeout(r, 10));
    await tick();
    stream?.send(new TextEncoder().encode("RFB 003.008\n"));
    await tick();
    stream?.send(Uint8Array.of(1));
    await tick();
    stream?.send(Uint8Array.of(1));
    await tick();
    const init = frames[3] as Uint8Array;
    const iv = new DataView(init.buffer, init.byteOffset, init.byteLength);
    expect([iv.getUint16(0), iv.getUint16(2)]).toEqual([640, 400]);
    expect(new TextDecoder().decode(init.slice(24))).toBe("fake console of VM 9001");
    stream?.send(Uint8Array.of(3, 0, 0, 0, 0, 0, 2, 128, 1, 144));
    await tick();
    stream?.send(Uint8Array.of(3, 1, 0, 0, 0, 0, 2, 128, 1, 144));
    await tick();
    expect(frames).toHaveLength(5);
    const update = frames[4] as Uint8Array;
    expect(update[0]).toBe(0);
    expect(update.length).toBe(16 + 640 * 400 * 4);
    await handle?.close();
  });

  it("refuses a console on a stopped VM and closes one when the VM stops", async () => {
    const hv = createFakeHypervisor();
    await expect(hv.openConsole?.(off)).rejects.toMatchObject({ code: "Conflict" });
    const handle = await hv.openConsole?.(web);
    const stream = await handle?.connect();
    const reason = new Promise<string | null>((r) => stream?.onClose(r));
    hv.setStatus(9001, "stopped");
    expect(await reason).toBe("vm-stopped");
  });
});

describe("fake snapshot delete (spec 050)", () => {
  it("removes a snapshot, re-parents its child and changes the digest", async () => {
    const hv = createFakeHypervisor({ taskDelayMs: 2 });
    const ref = { node: "node-a", vmid: 9001 };
    expect(hv.capabilities().snapshots.delete).toBe(true);
    for (const name of ["a1", "b2", "c3"]) {
      await done(hv, await hv.createSnapshot(ref, { name, description: "", includeMemory: false }));
    }
    const before = (await hv.getVm(ref))?.configDigest;
    expect((await done(hv, await hv.deleteSnapshot(ref, { name: "b2" }))).status).toBe("ok");
    const left = await hv.listSnapshots(ref);
    expect(left.map((s) => [s.name, s.parent])).toEqual([
      ["a1", null],
      ["c3", "a1"],
    ]);
    expect((await hv.getVm(ref))?.configDigest).not.toBe(before);
  });

  it("refuses an unknown name, the current state and a locked VM; failNext fails the task once", async () => {
    const hv = createFakeHypervisor({ taskDelayMs: 2 });
    const ref = { node: "node-a", vmid: 9001 };
    await done(
      hv,
      await hv.createSnapshot(ref, { name: "keep1", description: "", includeMemory: false }),
    );
    expect((await hv.precheck(ref, { kind: "snapshot.delete", name: "nope" })).ok).toBe(false);
    expect((await hv.precheck(ref, { kind: "snapshot.delete", name: "current" })).ok).toBe(false);
    await expect(hv.deleteSnapshot(ref, { name: "nope" })).rejects.toMatchObject({
      code: "NotFound",
    });
    hv.setLock(9001, "backup");
    expect((await hv.precheck(ref, { kind: "snapshot.delete", name: "keep1" })).ok).toBe(false);
    hv.setLock(9001, null);
    hv.failNext("deleteSnapshot", "snapshot has children");
    expect(await done(hv, await hv.deleteSnapshot(ref, { name: "keep1" }))).toEqual({
      status: "failed",
      exitMessage: "snapshot has children",
    });
    expect((await hv.listSnapshots(ref)).map((s) => s.name)).toEqual(["keep1"]);
  });
});

describe("templates, storages, bridges and addVm (spec 076)", () => {
  const seed = (): FakeSeed => ({
    nodes: [{ name: "node-a" }, { name: "node-b" }],
    vms: [
      { vmid: 10, name: "base", node: "node-a", status: "stopped", template: true },
      {
        vmid: 11,
        name: "full",
        node: "node-a",
        status: "stopped",
        template: true,
        lineageUnknown: true,
      },
      { vmid: 20, name: "web", node: "node-a", status: "running", clonedFrom: 10 },
      { vmid: 21, name: "web-2", node: "node-b", status: "stopped", clonedFrom: 10 },
    ],
  });

  it("lists templates with clone lineage, or null when the fake is told it is unknown", async () => {
    const hv = createFakeHypervisor({ seed: seed(), taskDelayMs: 1 });
    expect(hv.capabilities()).toMatchObject({ templates: true, storages: true, bridges: true });
    expect(await hv.listTemplates()).toEqual([
      { node: "node-a", vmid: 10, name: "base", clones: [20, 21] },
      { node: "node-a", vmid: 11, name: "full", clones: null },
    ]);
    expect((await hv.listVms()).map((v) => v.ref.vmid)).toEqual([20, 21]);
  });

  it("lists storages and bridges per node, from the seed or the defaults", async () => {
    const hv = createFakeHypervisor({ seed: seed() });
    const s = await hv.listStorages();
    expect(
      s
        .filter((x) => x.node === "node-b")
        .map((x) => x.id)
        .sort(),
    ).toEqual(["backups", "local-example"]);
    expect(s.find((x) => x.id === "local-example")?.content).toContain("images");
    expect(await hv.listBridges()).toEqual([
      { node: "node-a", name: "vmbr0" },
      { node: "node-b", name: "vmbr0" },
    ]);
    const custom = createFakeHypervisor({
      seed: {
        ...seed(),
        storages: [{ node: "node-a", id: "fast", content: ["images"] }],
        bridges: [{ node: "node-a", name: "br-lan" }],
      },
    });
    expect(await custom.listStorages()).toEqual([
      { node: "node-a", id: "fast", content: ["images"] },
    ]);
    expect(await custom.listBridges()).toEqual([{ node: "node-a", name: "br-lan" }]);
  });

  it("adds a VM out of band with the next free id, and refuses a taken id or name", async () => {
    const hv = createFakeHypervisor({ seed: seed() });
    const ref = hv.addVm({ name: "fresh", node: "node-b", status: "running", clonedFrom: 10 });
    expect(ref).toEqual({ node: "node-b", vmid: 22 });
    expect((await hv.getVm(ref))?.name).toBe("fresh");
    expect((await hv.listTemplates())[0]?.clones).toEqual([20, 21, 22]);
    expect(() => hv.addVm({ name: "web", node: "node-a", status: "running" })).toThrow(/name/);
    expect(() => hv.addVm({ vmid: 20, name: "other", node: "node-a", status: "running" })).toThrow(
      /20/,
    );
    expect(() => hv.addVm({ name: "x", node: "no-node", status: "running" })).toThrow(/node/);
  });
});

describe("fake load and node history (spec 106)", () => {
  const fixedClock = () => new Date("2026-01-01T00:00:00Z");

  it("currentLoad serves a sample per node and visible VM", async () => {
    const hv = createFakeHypervisor({ clock: fixedClock });
    const samples = await hv.currentLoad(new Date("2026-01-01T00:01:00Z"));
    const entities = samples.map((s) => s.entity);
    expect(entities).toContain("node:node-a");
    expect(entities).toContain("vm:9001");
    // Templates and containers are hidden.
    expect(entities).not.toContain("vm:9100");
    expect(entities).not.toContain("vm:9101");
    expect(samples.find((s) => s.entity === "vm:9001")).toMatchObject({
      status: "up",
      cpuPct: 20,
      memPct: 50,
    });
    expect(samples.find((s) => s.entity === "vm:9004")?.status).toBe("down");
    await expect(hv.currentLoad(new Date("2025-12-31T00:00:00Z"))).rejects.toMatchObject({
      code: "Unreachable",
    });
  });

  it("nodeResources and nodeMetrics are deterministic under the injected clock", async () => {
    const hv = createFakeHypervisor({ clock: fixedClock });
    const r = await hv.nodeResources("node-a");
    expect(r).toMatchObject({ node: "node-a", cores: 16, memoryMiB: 64 * 1024 });
    const a = await hv.nodeMetrics("node-a", "week");
    const b = await hv.nodeMetrics("node-a", "week");
    expect(a.points).toHaveLength(336);
    expect(a.points).toEqual(b.points);
    expect(a.points.at(-1)?.at.getTime()).toBe(fixedClock().getTime());
    await expect(hv.nodeMetrics("nope", "day")).rejects.toMatchObject({ code: "NotFound" });
    await expect(hv.nodeResources("nope")).rejects.toMatchObject({ code: "NotFound" });
  });
});
