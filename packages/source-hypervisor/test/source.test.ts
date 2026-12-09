import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { describe, expect, it } from "vitest";
import { createHypervisorSource } from "../src/index.js";

const soon = () => new Date(Date.now() + 2000);
const fixed = new Date("2026-12-09T10:00:00Z");
const make = () => {
  const hv = createFakeHypervisor();
  const src = createHypervisorSource(hv, {
    uiBaseUrl: "https://ui.example.internal/",
    clock: () => fixed,
  });
  return { hv, src };
};

describe("source-hypervisor", () => {
  it("declares live capabilities", () => {
    expect(make().src.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "live",
      kind: "live",
    });
  });

  it("puts the inventory first for a status word, then nodes, then VMs", async () => {
    const hits = await make().src.search("is demo-web running on node-a?", soon());
    expect(hits.map((h) => h.id)).toEqual(["inventory", "node/node-a", "vm/node-a/9001"]);
  });

  it("returns only the VM for a name question with no inventory word", async () => {
    const hits = await make().src.search("tell me about demo-db", soon());
    expect(hits.map((h) => h.id)).toEqual(["vm/node-a/9002"]);
  });

  it("matches a VM by id", async () => {
    const hits = await make().src.search("what is 9003", soon());
    expect(hits.map((h) => h.id)).toEqual(["vm/node-b/9003"]);
  });

  it("returns no hits for a question about nothing live", async () => {
    expect(await make().src.search("what is the backup policy", soon())).toEqual([]);
  });

  it("hides templates and containers", async () => {
    const item = await make().src.fetch("inventory", soon());
    expect(item?.content).toContain("demo-web");
    expect(item?.content).not.toContain("demo-template");
    expect(item?.content).not.toContain("demo-container");
  });

  it("builds an inventory table with one whole line per VM", async () => {
    const item = await make().src.fetch("inventory", soon());
    const rows = item?.content.split("\n").filter((l) => l.includes("| vmid "));
    expect(rows).toHaveLength(4);
    expect(rows?.[0]).toContain("status running");
    expect(item?.kind).toBe("live");
  });

  it("stamps read-time versions, locators and links", async () => {
    const { src } = make();
    const vm = await src.fetch("vm/node-a/9001", soon());
    expect(vm?.ref).toEqual({
      locator: "live:vm/node-a/9001",
      version: fixed.toISOString(),
      url: "https://ui.example.internal/vms/9001",
    });
    expect(vm?.content).toContain("Status: running");
    const node = await src.fetch("node/node-b", soon());
    expect(node?.ref.locator).toBe("live:node/node-b");
    expect(node?.content).toContain("demo-ci");
    expect(node?.content).not.toContain("demo-web");
    expect((await src.fetch("inventory", soon()))?.ref.locator).toBe("live:inventory");
  });

  it("omits links without a UI base URL", async () => {
    const src = createHypervisorSource(createFakeHypervisor());
    expect((await src.fetch("vm/node-a/9001", soon()))?.ref.url).toBeNull();
  });

  it("reflects live changes at the next read, and currentVersion reports gone for a missing VM", async () => {
    const { hv, src } = make();
    hv.setStatus(9001, "stopped");
    expect((await src.fetch("vm/node-a/9001", soon()))?.content).toContain("Status: stopped");
    const gone = await src.currentVersion(
      { locator: "live:vm/node-a/9999", version: "x", url: null },
      soon(),
    );
    expect(gone).toEqual({ known: false, reason: "gone" });
    const ok = await src.currentVersion(
      { locator: "live:vm/node-a/9001", version: "t1", url: null },
      soon(),
    );
    expect(ok).toEqual({ known: true, version: "t1" });
  });

  it("raises Unreachable when the hypervisor fails", async () => {
    const hv = createFakeHypervisor();
    hv.listVms = () => Promise.reject(new Error("boom"));
    const src = createHypervisorSource(hv);
    await expect(src.search("vms", soon())).rejects.toMatchObject({ code: "Unreachable" });
  });
});
