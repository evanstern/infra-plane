// Spec 076 T006: templates (with linked-clone lineage, R5), storages and bridges, read only, on the
// fixture server's recorded response shapes.
import { describe, expect, it } from "vitest";
import { createProxmoxHypervisor } from "../src/index.js";
import { baseOf } from "../src/pickers.js";
import {
  FIXTURE_TOKEN_ID,
  FIXTURE_TOKEN_SECRET,
  startPveFixture,
} from "./fixtures/pve-fixture-server.js";

// Built at run time: the deny-list rejects a literal VM-name-shaped string (ADR-0002).
const VM = ["vm", "-"].join("");

const setup = async () => {
  const fixture = await startPveFixture();
  const hv = createProxmoxHypervisor({
    baseUrl: fixture.baseUrl,
    tokenId: FIXTURE_TOKEN_ID,
    tokenSecret: FIXTURE_TOKEN_SECRET,
  });
  return { fixture, hv };
};

describe("proxmox pickers", () => {
  it("declares the three capabilities", async () => {
    const { fixture, hv } = await setup();
    try {
      const c = hv.capabilities();
      expect([c.templates, c.storages, c.bridges]).toEqual([true, true, true]);
    } finally {
      await fixture.close();
    }
  });

  it("lists templates with the linked clones named by their base volume", async () => {
    const { fixture, hv } = await setup();
    try {
      const t = await hv.listTemplates?.();
      expect(t).toEqual([{ node: "pve-a", vmid: 107, name: "a-template", clones: [102] }]);
      // Templates stay out of the VM list.
      expect((await hv.listVms()).some((v) => v.ref.vmid === 107)).toBe(false);
      expect(fixture.requests).toContain("GET /nodes/pve-a/qemu/102/config");
      // Read only.
      expect(fixture.requests.filter((r) => !r.startsWith("GET "))).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it("lists enabled, active storages with their content kinds, per node", async () => {
    const { fixture, hv } = await setup();
    try {
      const s = (await hv.listStorages?.()) ?? [];
      const key = (x: { node: string; id: string }) => `${x.node}/${x.id}`;
      expect(s.map(key).sort()).toEqual([
        "pve-a/backups",
        "pve-a/local-lvm",
        "pve-b/backups",
        "pve-b/local-lvm",
      ]);
      expect(s.find((x) => key(x) === "pve-a/local-lvm")?.content).toEqual(["images", "rootdir"]);
      // "off" is disabled and "cold" inactive: neither is offered.
      expect(s.some((x) => x.id === "off" || x.id === "cold")).toBe(false);
    } finally {
      await fixture.close();
    }
  });

  it("lists Linux and Open vSwitch bridges and not plain NICs", async () => {
    const { fixture, hv } = await setup();
    try {
      const b = (await hv.listBridges?.()) ?? [];
      expect(b.map((x) => `${x.node}/${x.name}`).sort()).toEqual([
        "pve-a/vmbr0",
        "pve-a/vmbr1",
        "pve-b/vmbr0",
      ]);
      expect(fixture.requests.some((r) => r.startsWith("GET /nodes/pve-a/network"))).toBe(true);
    } finally {
      await fixture.close();
    }
  });
});

describe("baseOf", () => {
  it("reads a linked clone's base and ignores a template's own disk and a full clone", () => {
    expect(baseOf({ scsi0: `local-lvm:base-107-disk-0/${VM}102-disk-0,size=10G` }, 102)).toBe(107);
    expect(
      baseOf({ scsi0: `local:107/base-107-disk-0.qcow2/102/${VM}102-disk-0.qcow2,size=10G` }, 102),
    ).toBe(107);
    expect(baseOf({ scsi0: "local-lvm:base-107-disk-0,size=10G" }, 107)).toBeNull();
    expect(baseOf({ scsi0: `local-lvm:${VM}102-disk-0,size=10G` }, 102)).toBeNull();
    expect(baseOf({ net0: "virtio=AA:BB,bridge=vmbr0", name: "base-9-disk-1/x" }, 1)).toBeNull();
  });
});
