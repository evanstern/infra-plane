import { PortError } from "@infra-plane/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
      { storage: "backups", mode: "snapshot" },
    );
    expect(task.startsWith("UPID:pve-a:")).toBe(true);
    const body = fixture.bodies.get("POST /nodes/pve-a/vzdump") ?? "";
    expect(body).toContain("vmid=101");
    expect(body).toContain("storage=backups");
    expect(body).toContain("mode=snapshot");
    expect((await waitForTask(hv, task)).status).toBe("ok");
    expect(
      (await hv.listBackups()).filter((b) => b.vmid === 101 && b.outcome === "ok"),
    ).toHaveLength(2);
  });

  it("prechecks: refuses a locked VM, an unknown storage and a disabled storage", async () => {
    const check = (vmid: number, storage: string) =>
      hv.precheck({ node: "pve-a", vmid }, { kind: "vm.backup", storage, mode: "snapshot" });
    expect((await check(101, "backups")).ok).toBe(true);
    expect(await check(106, "backups")).toMatchObject({ ok: false });
    expect(await check(101, "nope")).toMatchObject({ ok: false });
    expect(await check(101, "off")).toMatchObject({ ok: false });
  });

  it("maps a refused vzdump on an unknown storage to Invalid", async () => {
    await expect(
      hv.backup({ node: "pve-a", vmid: 101 }, { storage: "nope", mode: "snapshot" }),
    ).rejects.toSatisfy((e: unknown) => e instanceof PortError && e.code === "Invalid");
  });
});
