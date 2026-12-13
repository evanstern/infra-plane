import { PortError } from "@infra-plane/core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createProxmoxHypervisor } from "../src/index.js";
import {
  FIXTURE_TOKEN_ID,
  FIXTURE_TOKEN_SECRET,
  type PveFixture,
  startPveFixture,
} from "./fixtures/pve-fixture-server.js";
import { waitForTask } from "./helpers.js";

let fixture: PveFixture;
let hv: ReturnType<typeof createProxmoxHypervisor>;
beforeAll(async () => {
  fixture = await startPveFixture();
  hv = createProxmoxHypervisor({
    baseUrl: fixture.baseUrl,
    tokenId: FIXTURE_TOKEN_ID,
    tokenSecret: FIXTURE_TOKEN_SECRET,
  });
});
afterAll(() => fixture.close());

describe("proxmox backups", () => {
  it("reports backups capabilities", () => {
    expect(hv.capabilities().backups).toEqual({ list: true, create: true });
  });

  it("lists backups with verification, size and time, deduplicated across nodes", async () => {
    const all = await hv.listBackups();
    const ok = all.filter((b) => b.outcome === "ok");
    expect(ok.map((b) => b.vmid).sort()).toEqual([101, 102, 103, 999]);
    expect(new Set(all.map((b) => b.id)).size).toBe(all.length);
    const by = (vmid: number) => ok.find((b) => b.vmid === vmid);
    expect(by(101)).toMatchObject({
      node: "pve-a",
      storage: "backups",
      verification: null,
      sizeBytes: 1000,
    });
    expect(by(101)?.at.getTime()).toBe(1_700_000_100_000);
    expect(by(102)?.verification).toBe("ok");
    expect(by(103)?.verification).toBe("failed");
    expect(by(999)?.sizeBytes).toBeNull();
  });

  it("asks only for enabled backup storages and the content type", async () => {
    const seen = fixture.requests.filter((r) => r.includes("/storage"));
    expect(seen.some((r) => r.endsWith("/storage/off/content"))).toBe(false);
    expect(seen.some((r) => r.endsWith("/storage/backups/content"))).toBe(true);
  });

  it("reports a failed vzdump task by its vmid and drops one without a vmid", async () => {
    const failed = (await hv.listBackups()).filter((b) => b.outcome === "failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({
      vmid: 103,
      node: "pve-a",
      storage: "(unknown)",
      sizeBytes: null,
      verification: null,
    });
    expect(failed[0]?.at.getTime()).toBe(1_700_001_050_000);
  });

  it("sends vmid, storage and mode to vzdump and returns the UPID", async () => {
    const task = await hv.backup(
      { node: "pve-a", vmid: 101 },
      { storage: "backups", mode: "snapshot", compress: "zstd" },
    );
    expect(task.startsWith("UPID:pve-a:")).toBe(true);
    const body = fixture.bodies.get("POST /nodes/pve-a/vzdump") ?? "";
    expect(body).toContain("vmid=101");
    expect(body).toContain("storage=backups");
    expect(body).toContain("mode=snapshot");
    expect(body).toContain("compress=zstd");
    expect((await waitForTask(hv, task)).status).toBe("ok");
    expect(
      (await hv.listBackups()).filter((b) => b.vmid === 101 && b.outcome === "ok"),
    ).toHaveLength(2);
  });

  it("sends compress=0 for none and the named mode otherwise (SC1)", async () => {
    const bodyFor = async (compress: "zstd" | "gzip" | "lzo" | "none"): Promise<string> => {
      await hv.backup(
        { node: "pve-a", vmid: 101 },
        { storage: "backups", mode: "snapshot", compress },
      );
      return fixture.bodies.get("POST /nodes/pve-a/vzdump") ?? "";
    };
    expect(await bodyFor("none")).toContain("compress=0");
    expect(await bodyFor("gzip")).toContain("compress=gzip");
    expect(await bodyFor("lzo")).toContain("compress=lzo");
  });

  it("prechecks: refuses a locked VM, an unknown storage and a disabled storage", async () => {
    const check = (vmid: number, storage: string) =>
      hv.precheck(
        { node: "pve-a", vmid },
        { kind: "vm.backup", storage, mode: "snapshot", compress: "zstd" },
      );
    expect((await check(101, "backups")).ok).toBe(true);
    expect(await check(106, "backups")).toMatchObject({ ok: false });
    expect(await check(101, "nope")).toMatchObject({ ok: false });
    expect(await check(101, "off")).toMatchObject({ ok: false });
  });

  it("maps a refused vzdump on an unknown storage to Invalid", async () => {
    await expect(
      hv.backup(
        { node: "pve-a", vmid: 101 },
        { storage: "nope", mode: "snapshot", compress: "zstd" },
      ),
    ).rejects.toSatisfy((e: unknown) => e instanceof PortError && e.code === "Invalid");
  });

  describe("plan checks (spec 079)", () => {
    const GIB = 1024 ** 3;
    const check = (vmid = 101, storage = "backups") =>
      hv.precheck(
        { node: "pve-a", vmid },
        { kind: "vm.backup", storage, mode: "snapshot", compress: "zstd" },
      );
    const row = () => {
      const r = fixture.storages["pve-a"]?.find((s) => s.name === "backups");
      if (!r) throw new Error("fixture storage missing");
      return r;
    };
    const vm = () => {
      const v = fixture.vms.find((x) => x.vmid === 101);
      if (!v) throw new Error("fixture vm missing");
      return v;
    };
    const reasonOf = (r: { ok: boolean; reason?: string }) => (r.ok ? "" : (r.reason ?? ""));

    afterEach(() => {
      fixture.permissions.clear();
      Object.assign(row(), { type: "dir", total: 1000 * GIB, avail: 500 * GIB });
      delete vm().extraConfig.scsi1;
      delete vm().extraConfig.sata0;
      vm().disks.virtio1 = { volume: "local-lvm:vm-disk-b", sizeGiB: 0.5 };
    });

    it("refuses without VM.Backup and names the privilege and path (SC1)", async () => {
      fixture.permissions.set("/vms/101", { "VM.Audit": 1 });
      const r = await check();
      expect(r.ok).toBe(false);
      expect(reasonOf(r)).toContain("VM.Backup");
      expect(reasonOf(r)).toContain("/vms/101");
      expect(reasonOf(r)).toContain("administrator");
    });

    it("refuses without Datastore.AllocateSpace, and treats an empty answer as no right (SC1)", async () => {
      fixture.permissions.set("/storage/backups", {});
      const r = await check();
      expect(reasonOf(r)).toContain("Datastore.AllocateSpace");
      expect(reasonOf(r)).toContain("/storage/backups");
    });

    it("names every missing privilege", async () => {
      fixture.permissions.set("/vms/101", {});
      fixture.permissions.set("/storage/backups", { "Datastore.AllocateSpace": 0 });
      const r = reasonOf(await check());
      expect(r).toContain("VM.Backup on /vms/101");
      expect(r).toContain("Datastore.AllocateSpace on /storage/backups");
    });

    it("throws when the permission read fails (SC4)", async () => {
      fixture.permissions.set("/vms/101", null);
      await expect(check()).rejects.toBeInstanceOf(PortError);
    });

    it("refuses a physical disk by key and holds no device path (SC2, SC5)", async () => {
      vm().extraConfig.scsi1 = "/dev/disk/by-id/ata-EXAMPLE,size=3907018584K";
      const r = reasonOf(await check());
      expect(r).toContain("scsi1");
      expect(r).toContain("backup=0");
      expect(r).not.toContain("/dev");
      expect(r).not.toContain("EXAMPLE");
    });

    it("passes a physical disk with backup=0, and it adds nothing to the need (SC2)", async () => {
      vm().extraConfig.scsi1 = "/dev/disk/by-id/ata-EXAMPLE,backup=0,size=3907018584K";
      row().avail = 20 * GIB;
      row().total = 20 * GIB;
      expect((await check()).ok).toBe(true);
    });

    it("ignores a cdrom and a none volume", async () => {
      vm().extraConfig.sata0 = "none,media=cdrom";
      expect((await check()).ok).toBe(true);
    });

    it("refuses when the disks exceed the free space less the reserve, with both sizes (SC3)", async () => {
      // Need 10.5 GiB. Reserve is min(5% of 100 GiB, 10 GiB) = 5 GiB.
      row().total = 100 * GIB;
      row().avail = 15 * GIB;
      const r = reasonOf(await check());
      expect(r).toContain("10.5 GiB");
      expect(r).toContain("15.0 GiB");
      expect(r).toContain("backups");
      expect(r).toContain("up to");
    });

    it("passes when the need fits the free space less the reserve exactly (SC3)", async () => {
      row().total = 100 * GIB;
      row().avail = 15.5 * GIB;
      expect((await check()).ok).toBe(true);
    });

    it("skips the space check when it cannot be known (SC4)", async () => {
      row().total = 100 * GIB;
      row().avail = 1 * GIB;
      row().type = "pbs";
      expect((await check()).ok).toBe(true);
      row().type = "dir";
      expect((await check()).ok).toBe(false);
      delete row().avail;
      expect((await check()).ok).toBe(true);
      row().avail = 1 * GIB;
      vm().extraConfig.sata0 = "local-lvm:vm-disk-c";
      expect((await check()).ok).toBe(true);
    });
  });
  describe("disk facts (spec 081)", () => {
    const vm = () => {
      const v = fixture.vms.find((x) => x.vmid === 101);
      if (!v) throw new Error("fixture vm missing");
      return v;
    };
    afterEach(() => {
      delete vm().extraConfig.scsi1;
      delete vm().extraConfig.sata0;
    });

    it("reports each disk with size, the backup option and whether it is physical (D4)", async () => {
      vm().extraConfig.scsi1 = "/dev/disk/by-id/ata-EXAMPLE,backup=0,size=3907018584K";
      vm().extraConfig.sata0 = "none,media=cdrom";
      const facts = await hv.backupDisks?.({ node: "pve-a", vmid: 101 });
      const by = (k: string) => facts?.find((d) => d.key === k);
      expect(by("scsi1")).toEqual({
        key: "scsi1",
        sizeBytes: 3907018584 * 1024,
        included: false,
        backupOption: "off",
        physical: true,
      });
      expect(by("sata0")).toMatchObject({ included: false, backupOption: null, physical: false });
      expect(by("virtio1")).toMatchObject({ included: true, backupOption: null, physical: false });
    });

    it("a true backup option reads as on", async () => {
      vm().extraConfig.scsi1 = "local-lvm:vm-disk-x,backup=1,size=1G";
      const facts = await hv.backupDisks?.({ node: "pve-a", vmid: 101 });
      expect(facts?.find((d) => d.key === "scsi1")).toMatchObject({
        included: true,
        backupOption: "on",
      });
    });

    it("never returns a device path or serial (SC7)", async () => {
      vm().extraConfig.scsi1 = "/dev/disk/by-id/ata-EXAMPLE-SERIAL123,size=1G";
      const facts = await hv.backupDisks?.({ node: "pve-a", vmid: 101 });
      const text = JSON.stringify(facts);
      expect(text).not.toContain("/dev");
      expect(text).not.toContain("EXAMPLE");
      expect(text).not.toContain("SERIAL123");
    });
  });
  describe("fleecing (spec 081 D12, D13, D14)", () => {
    const withFleecing = (fleecingStorage: string) =>
      createProxmoxHypervisor({
        baseUrl: fixture.baseUrl,
        tokenId: FIXTURE_TOKEN_ID,
        tokenSecret: FIXTURE_TOKEN_SECRET,
        fleecingStorage,
      });
    const check = (adapter: typeof hv) =>
      adapter.precheck(
        { node: "pve-a", vmid: 101 },
        { kind: "vm.backup", storage: "backups", mode: "snapshot", compress: "zstd" },
      );
    const reasonOf = (r: { ok: boolean; reason?: string }) => (r.ok ? "" : (r.reason ?? ""));

    afterEach(() => fixture.permissions.clear());

    it("SC6: sends the fleecing option only when a storage is configured, and never bwlimit", async () => {
      const key = "POST /nodes/pve-a/vzdump";
      await hv.backup(
        { node: "pve-a", vmid: 101 },
        { storage: "backups", mode: "snapshot", compress: "zstd" },
      );
      const plain = fixture.bodies.get(key) ?? "";
      expect(plain).not.toContain("fleecing");
      expect(plain).not.toContain("bwlimit");
      await withFleecing("local-lvm").backup(
        { node: "pve-a", vmid: 101 },
        { storage: "backups", mode: "snapshot", compress: "zstd" },
      );
      const fleeced = new URLSearchParams(fixture.bodies.get(key) ?? "");
      expect(fleeced.get("fleecing")).toBe("enabled=1,storage=local-lvm");
      expect(fleeced.get("vmid")).toBe("101");
      expect(fleeced.get("storage")).toBe("backups");
      expect(fleeced.has("bwlimit")).toBe(false);
    });

    it("passes the precheck with an active fleecing storage and the right", async () => {
      expect((await check(withFleecing("local-lvm"))).ok).toBe(true);
    });

    it("refuses a fleecing storage that is not active or not known, naming it", async () => {
      for (const name of ["cold", "nowhere"]) {
        const r = reasonOf(await check(withFleecing(name)));
        expect(r).toContain(`fleecing storage "${name}"`);
        expect(r).toContain("pve-a");
      }
    });

    it("refuses without Datastore.AllocateSpace on the fleecing storage, in the form of spec 079 D3", async () => {
      fixture.permissions.set("/storage/local-lvm", { "Datastore.Audit": 1 });
      const r = reasonOf(await check(withFleecing("local-lvm")));
      expect(r).toContain("Datastore.AllocateSpace on /storage/local-lvm");
      expect(r).toContain("administrator");
      fixture.permissions.set("/vms/101", {});
      const both = reasonOf(await check(withFleecing("local-lvm")));
      expect(both).toContain("VM.Backup on /vms/101");
      expect(both).toContain("Datastore.AllocateSpace on /storage/local-lvm");
    });

    it("the unconfigured precheck is unchanged: it does not read the fleecing storage", async () => {
      fixture.permissions.set("/storage/local-lvm", {});
      expect((await check(hv)).ok).toBe(true);
    });

    it("refuses a storage id that could carry another option", () => {
      expect(() => withFleecing("a,storage=b")).toThrow(/storage id/);
    });
  });
});
