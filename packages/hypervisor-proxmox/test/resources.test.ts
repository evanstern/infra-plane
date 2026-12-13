import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createProxmoxHypervisor } from "../src/index.js";
import {
  FIXTURE_CONSOLE_PASSWORD,
  FIXTURE_CONSOLE_USER,
  FIXTURE_TOKEN_ID,
  FIXTURE_TOKEN_SECRET,
  startPveFixture,
} from "./fixtures/pve-fixture-server.js";
import { waitForTask } from "./helpers.js";

const setup = async () => {
  const fixture = await startPveFixture();
  const hv = createProxmoxHypervisor({
    baseUrl: fixture.baseUrl,
    tokenId: FIXTURE_TOKEN_ID,
    tokenSecret: FIXTURE_TOKEN_SECRET,
  });
  return { fixture, hv };
};
const a = (vmid: number) => ({ node: "pve-a", vmid });

describe("proxmox capabilities (spec 062)", () => {
  it("declares resources, metrics and resize; the console only with a console credential", async () => {
    const { fixture, hv } = await setup();
    try {
      const caps = hv.capabilities();
      expect([caps.resources, caps.metrics, caps.resizeDisk, caps.console]).toEqual([
        true,
        true,
        true,
        false,
      ]);
      await expect(hv.openConsole?.(a(101))).rejects.toMatchObject({ code: "Invalid" });
      const withConsole = createProxmoxHypervisor({
        baseUrl: fixture.baseUrl,
        tokenId: FIXTURE_TOKEN_ID,
        tokenSecret: FIXTURE_TOKEN_SECRET,
        console: { user: FIXTURE_CONSOLE_USER, password: FIXTURE_CONSOLE_PASSWORD },
      });
      expect(withConsole.capabilities().console).toBe(true);
    } finally {
      await fixture.close();
    }
  });
});

describe("proxmox vmResources", () => {
  it("parses cores, sockets, memory, balloon, sized disks and passthrough devices", async () => {
    const { fixture, hv } = await setup();
    try {
      const res = await hv.vmResources?.(a(101));
      expect(res).toMatchObject({ cores: 4, sockets: 1, memoryMiB: 4096, balloonMiB: 1024 });
      expect(res?.disks).toEqual([
        { id: "scsi0", sizeGiB: 10, storage: "local-lvm", bus: "scsi" },
        { id: "virtio1", sizeGiB: 0.5, storage: "local-lvm", bus: "virtio" },
      ]);
      // The cdrom (ide2) is not a disk.
      expect(res?.devices).toEqual([
        { id: "hostpci0", kind: "gpu", name: "Example GPU" },
        { id: "usb0", kind: "usb", name: "1234:abcd" },
      ]);
      expect(fixture.requests).toContain("GET /nodes/pve-a/hardware/pci");
    } finally {
      await fixture.close();
    }
  });

  it("falls back to the address when the PCI listing is not allowed, and reads balloon 0 as off", async () => {
    const { fixture, hv } = await setup();
    try {
      const res = await hv.vmResources?.({ node: "pve-b", vmid: 201 });
      expect(res?.sockets).toBe(2);
      expect(res?.balloonMiB).toBeNull();
      expect(res?.devices).toEqual([{ id: "hostpci0", kind: "other", name: "0000:03:00.0" }]);
    } finally {
      await fixture.close();
    }
  });

  it("throws NotFound for a missing VM", async () => {
    const { fixture, hv } = await setup();
    try {
      await expect(hv.vmResources?.(a(999))).rejects.toMatchObject({ code: "NotFound" });
    } finally {
      await fixture.close();
    }
  });
});

describe("proxmox vmMetrics", () => {
  it("maps rrddata to ordered percent and rate points, keeping gaps as null", async () => {
    const { fixture, hv } = await setup();
    try {
      const m = await hv.vmMetrics?.(a(101), "week");
      expect(m?.timeframe).toBe("week");
      expect(m?.points).toHaveLength(56);
      const [first, second] = m?.points ?? [];
      expect(first).toMatchObject({ cpuPct: null, memPct: null, netInBps: null });
      expect(second?.cpuPct).toBeCloseTo(10.1, 5);
      expect(second?.memPct).toBe(50);
      expect(second).toMatchObject({ diskReadBps: 1001, diskWriteBps: 2001, netInBps: 301 });
      expect(second?.netOutBps).toBe(401);
      const times = (m?.points ?? []).map((p) => p.at.getTime());
      expect([...times].sort((x, y) => x - y)).toEqual(times);
      expect(fixture.requests).toContain("GET /nodes/pve-a/qemu/101/rrddata");
      expect((await hv.vmMetrics?.(a(101), "hour"))?.points).toHaveLength(60);
      expect((await hv.vmMetrics?.(a(101), "day"))?.points).toHaveLength(48);
    } finally {
      await fixture.close();
    }
  });
});

describe("proxmox resizeDisk", () => {
  it("sends an absolute size in GiB and follows the task", async () => {
    const { fixture, hv } = await setup();
    try {
      const task = await hv.resizeDisk?.(a(101), "scsi0", 16);
      expect(fixture.bodies.get("PUT /nodes/pve-a/qemu/101/resize")).toBe("disk=scsi0&size=16G");
      expect((await waitForTask(hv, task ?? "")).status).toBe("ok");
      expect((await hv.vmResources?.(a(101)))?.disks[0]?.sizeGiB).toBe(16);
    } finally {
      await fixture.close();
    }
  });

  it("refuses a shrink, an equal size, an unknown disk and a locked VM before any write", async () => {
    const { fixture, hv } = await setup();
    try {
      await expect(hv.resizeDisk?.(a(101), "scsi0", 10)).rejects.toMatchObject({
        code: "Invalid",
      });
      await expect(hv.resizeDisk?.(a(101), "scsi0", 4)).rejects.toMatchObject({ code: "Invalid" });
      await expect(hv.resizeDisk?.(a(101), "scsi9", 40)).rejects.toMatchObject({
        code: "NotFound",
      });
      await expect(hv.resizeDisk?.(a(106), "scsi0", 40)).rejects.toMatchObject({
        code: "Conflict",
      });
      await expect(hv.resizeDisk?.(a(101), "scsi0", 12.5)).rejects.toMatchObject({
        code: "Invalid",
      });
      expect(fixture.requests.filter((r) => r.startsWith("PUT "))).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it("treats a null answer (a synchronous resize) as a finished task", async () => {
    const config = { cores: 1, memory: 512, scsi0: "local-lvm:vm-1-disk-0,size=4G", digest: "d" };
    const client = {
      get: async () => config,
      post: async () => null,
      delete: async () => null,
      put: async () => null,
    };
    const hv = createProxmoxHypervisor({
      baseUrl: "http://unused.example.internal",
      tokenId: "t",
      tokenSecret: "s",
      client,
    });
    const task = (await hv.resizeDisk?.({ node: "pve-a", vmid: 1 }, "scsi0", 8)) ?? "";
    expect(await hv.taskStatus(task)).toEqual({ status: "ok", exitMessage: null });
    expect((await hv.taskLog(task, { fromLine: 0 })).lines).toEqual([]);
    await expect(hv.taskStatus("not-a-task")).rejects.toBeInstanceOf(PortError);
  });
});

describe("proxmox load and node history (spec 106)", () => {
  it("declares load and nodeMetrics", async () => {
    const { fixture, hv } = await setup();
    try {
      expect([hv.capabilities().load, hv.capabilities().nodeMetrics]).toEqual([true, true]);
    } finally {
      await fixture.close();
    }
  });

  it("currentLoad maps nodes and VMs from one read; disk 0 without an agent reads null", async () => {
    const { fixture, hv } = await setup();
    try {
      const samples = await hv.currentLoad?.(new Date(Date.now() + 60_000));
      expect(fixture.requests.filter((r) => r === "GET /cluster/resources")).toHaveLength(1);
      const by = new Map((samples ?? []).map((s) => [s.entity, s]));
      expect(by.get("node:pve-a")).toMatchObject({
        name: "pve-a",
        status: "up",
        cpuPct: 25,
        memPct: 25,
        diskPct: 20,
      });
      expect(by.get("node:pve-b")).toMatchObject({
        status: "down",
        cpuPct: null,
        memPct: null,
        diskPct: null,
      });
      // 101 reports 4 GiB of its 10 GiB; 102 is stopped (disk 0 is a real 0); 103 is running, disk 0.
      expect(by.get("vm:101")).toMatchObject({ status: "up", cpuPct: 2, memPct: 50, diskPct: 40 });
      expect(by.get("vm:102")).toMatchObject({ status: "down", diskPct: 0 });
      expect(by.get("vm:103")?.diskPct).toBeNull();
      // Templates and containers are not samples.
      expect(by.has("vm:107")).toBe(false);
      expect(by.has("vm:108")).toBe(false);
    } finally {
      await fixture.close();
    }
  });

  it("currentLoad past its deadline throws Unreachable without a request", async () => {
    const { fixture, hv } = await setup();
    try {
      await expect(hv.currentLoad?.(new Date(Date.now() - 1))).rejects.toMatchObject({
        code: "Unreachable",
      });
      expect(fixture.requests).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it("nodeResources maps cores, sockets, memory, root disk and uptime", async () => {
    const { fixture, hv } = await setup();
    try {
      const r = await hv.nodeResources?.("pve-a");
      expect(r).toMatchObject({
        node: "pve-a",
        cores: 8,
        sockets: 1,
        memoryMiB: 32 * 1024,
        diskTotalBytes: 100 * 1024 ** 3,
        diskUsedBytes: 20 * 1024 ** 3,
        uptimeSec: 86_400,
      });
      await expect(hv.nodeResources?.("pve-x")).rejects.toMatchObject({ code: "NotFound" });
    } finally {
      await fixture.close();
    }
  });

  it("nodeMetrics maps every point field and leaves the empty first point null", async () => {
    const { fixture, hv } = await setup();
    try {
      const m = await hv.nodeMetrics?.("pve-a", "week");
      expect(m?.points).toHaveLength(56);
      expect(m?.points[0]).toMatchObject({ cpuPct: null, memPct: null, netInBps: null });
      expect(m?.points[1]).toMatchObject({
        memPct: 25,
        diskReadBps: null,
        netInBps: 501,
        netOutBps: 601,
      });
      expect(m?.points[1]?.cpuPct).toBeCloseTo(20.1, 5);
      expect(fixture.requests).toContain("GET /nodes/pve-a/rrddata");
      await expect(hv.nodeMetrics?.("pve-x", "day")).rejects.toMatchObject({ code: "NotFound" });
    } finally {
      await fixture.close();
    }
  });
});
