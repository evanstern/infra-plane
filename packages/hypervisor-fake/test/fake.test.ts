import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeHypervisor, startFakeControl } from "../src/index.js";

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
  const backup = { storage: "backups", mode: "snapshot" } as const;

  it("seeds a failed verification, a failed run and an orphaned backup", async () => {
    const hv = createFakeHypervisor();
    const all = await hv.listBackups();
    expect(all.some((b) => b.verification === "failed")).toBe(true);
    expect(all.some((b) => b.outcome === "failed")).toBe(true);
    const inventory = new Set((await hv.listVms()).map((v) => v.ref.vmid));
    expect(all.some((b) => !inventory.has(b.vmid))).toBe(true);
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
      hv.precheck(ref, { kind: "vm.backup", storage, mode: "snapshot" });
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
