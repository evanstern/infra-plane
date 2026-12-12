import { hypervisorContract } from "@infra-plane/core/test/contract";
import { expect, it } from "vitest";
import { createProxmoxHypervisor } from "../src/index.js";
import {
  FIXTURE_CONSOLE_PASSWORD,
  FIXTURE_CONSOLE_USER,
  FIXTURE_TOKEN_ID,
  FIXTURE_TOKEN_SECRET,
  startPveFixture,
} from "./fixtures/pve-fixture-server.js";
import { waitForTask } from "./helpers.js";

const connect = async () => {
  const fixture = await startPveFixture();
  const hv = createProxmoxHypervisor({
    baseUrl: fixture.baseUrl,
    tokenId: FIXTURE_TOKEN_ID,
    tokenSecret: FIXTURE_TOKEN_SECRET,
    console: { user: FIXTURE_CONSOLE_USER, password: FIXTURE_CONSOLE_PASSWORD },
  });
  return { fixture, hv };
};

hypervisorContract("proxmox (fixture server)", async () => {
  const { fixture, hv } = await connect();
  const ref = (vmid: number) => ({ node: "pve-a", vmid });
  return {
    hv,
    fixtures: {
      running: ref(101),
      stopped: ref(102),
      ignoresShutdown: ref(103),
      noSnapshotStorage: ref(104),
      memoryBlocked: ref(105),
      locked: ref(106),
      missing: ref(999),
      template: ref(107),
    },
    waitForTask: (task) => waitForTask(hv, task),
    cleanup: () => fixture.close(),
  };
});

it("proxmox adapter: filters, request shapes and drift", async () => {
  const { fixture, hv } = await connect();
  try {
    const vms = await hv.listVms();
    expect(vms.map((v) => v.ref.vmid).sort()).toEqual([101, 102, 103, 104, 105, 106, 201]);
    expect(vms.every((v) => v.disk.used === null && v.disk.max > 0)).toBe(true);
    expect(vms.find((v) => v.ref.vmid === 106)?.lock).toBe("backup");
    expect((await hv.listNodes()).map((n) => n.name)).toEqual(["pve-a", "pve-b"]);

    await hv.shutdown({ node: "pve-a", vmid: 101 }, { timeoutSec: 30 });
    const body = fixture.bodies.get("POST /nodes/pve-a/qemu/101/status/shutdown") ?? "";
    expect(body).toContain("forceStop=0");
    expect(body).toContain("timeout=30");

    await hv.createSnapshot(
      { node: "pve-a", vmid: 102 },
      { name: "s1", description: "d", includeMemory: false },
    );
    await hv.rollback({ node: "pve-a", vmid: 102 }, { name: "s1" });
    expect(fixture.bodies.get("POST /nodes/pve-a/qemu/102/snapshot/s1/rollback")).toContain(
      "start=0",
    );

    // Delete is a DELETE on the snapshot's own path and returns the task id.
    const task = await hv.deleteSnapshot({ node: "pve-a", vmid: 102 }, { name: "s1" });
    expect(task).toMatch(/^UPID:pve-a:/);
    expect(fixture.requests).toContain("DELETE /nodes/pve-a/qemu/102/snapshot/s1");
    expect(await hv.listSnapshots({ node: "pve-a", vmid: 102 })).toEqual([]);
    await expect(
      hv.deleteSnapshot({ node: "pve-a", vmid: 102 }, { name: "s1" }),
    ).rejects.toMatchObject({ code: "NotFound" });
    await expect(
      hv.deleteSnapshot({ node: "pve-a", vmid: 102 }, { name: "current" }),
    ).rejects.toMatchObject({ code: "Invalid" });
    expect(hv.capabilities().snapshots.delete).toBe(true);

    // A VM asked for on the wrong node (migrated away) reads as gone.
    expect(await hv.getVm({ node: "pve-b", vmid: 101 })).toBeNull();
    expect((await hv.getVm({ node: "pve-b", vmid: 201 }))?.configDigest).toMatch(/^[0-9a-f]{40}$/);
  } finally {
    await fixture.close();
  }
});
