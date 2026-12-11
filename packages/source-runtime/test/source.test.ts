import { createRuntimeInventoryService } from "@infra-plane/core";
import { createDemoRuntimes } from "@infra-plane/runtime-fake";
import { describe, expect, it } from "vitest";
import { createRuntimeSource } from "../src/index.js";

const soon = () => new Date(Date.now() + 2000);
const fixed = new Date("2026-12-09T10:00:00Z");

const make = async () => {
  const demo = createDemoRuntimes({ clock: () => fixed });
  const inventory = createRuntimeInventoryService(
    demo.map((d) => ({ port: d.runtime, vmid: d.vmid })),
    { clock: () => fixed },
  );
  await inventory.refreshNow();
  const src = createRuntimeSource(inventory, {
    uiBaseUrl: "https://ui.example.internal/",
    clock: () => fixed,
  });
  return { demo, inventory, src };
};

describe("source-runtime", () => {
  it("declares live capabilities", async () => {
    expect((await make()).src.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "live",
      kind: "live",
    });
  });

  it("puts the inventory first for a runtime word, then nothing unrelated", async () => {
    const { src } = await make();
    const hits = await src.search("which containers are running", soon());
    expect(hits[0]?.id).toBe("inventory");
    expect(await src.search("what is the backup policy", soon())).toEqual([]);
  });

  it("finds a stack by its name and a stack by one of its workloads", async () => {
    const { src } = await make();
    const byStack = await src.search("tell me about the shop stack", soon());
    expect(byStack.map((h) => h.id)).toContain("stack/docker-example-01/shop");
    const byWorkload = await src.search("is shop-cache-1 healthy", soon());
    expect(byWorkload.map((h) => h.id)).toContain("stack/docker-example-01/shop");
    expect(byWorkload.map((h) => h.id)).not.toContain("stack/docker-example-01/proxy");
  });

  it("builds one item per stack with one whole line per workload and the read time", async () => {
    const { src } = await make();
    const item = await src.fetch("stack/docker-example-01/shop", soon());
    expect(item?.kind).toBe("live");
    expect(item?.content).toContain("Stack shop on runtime host docker-example-01");
    expect(item?.content).toContain(`Read: ${fixed.toISOString()}`);
    const rows = item?.content.split("\n").filter((l) => l.includes("| id "));
    expect(rows).toHaveLength(3);
    expect(rows?.find((r) => r.startsWith("shop-worker-1"))).toContain("state exited");
    expect(rows?.find((r) => r.startsWith("shop-cache-1"))).toContain("health unhealthy");
    expect(item?.content).toContain("Volumes (");
    expect(item?.content).toContain("shop_db");
  });

  it("stamps read-time versions, locators and links", async () => {
    const { src } = await make();
    const item = await src.fetch("stack/docker-example-01/shop", soon());
    expect(item?.ref).toEqual({
      locator: "live:stack/docker-example-01/shop",
      version: fixed.toISOString(),
      url: "https://ui.example.internal/estate/stacks/docker-example-01%2Fshop",
    });
    expect((await src.fetch("inventory", soon()))?.ref.locator).toBe("live:inventory");
  });

  it("omits links without a UI base URL", async () => {
    const { inventory } = await make();
    const src = createRuntimeSource(inventory);
    expect((await src.fetch("stack/docker-example-01/shop", soon()))?.ref.url).toBeNull();
  });

  it("says so when the host is unreachable, and keeps the last good read time", async () => {
    const { demo, inventory, src } = await make();
    const first = demo[0]?.runtime;
    if (!first) throw new Error("no demo host");
    first.listWorkloads = () => Promise.reject(new Error("host down"));
    await inventory.refreshNow();
    const item = await src.fetch("stack/docker-example-01/shop", soon());
    expect(item?.content).toContain("last good read");
    expect(item?.content).toContain("unreachable");
    expect(item?.ref.version).toBe(fixed.toISOString());
  });

  it("returns nothing before any host exists and for unknown ids", async () => {
    const empty = createRuntimeSource(createRuntimeInventoryService([], { clock: () => fixed }));
    expect(await empty.search("containers", soon())).toEqual([]);
    expect(await empty.fetch("inventory", soon())).toBeNull();
    const { src } = await make();
    expect(await src.fetch("stack/docker-example-01/nope", soon())).toBeNull();
    expect(await src.fetch("weird", soon())).toBeNull();
  });

  it("reflects live changes at the next read; currentVersion reports gone for a missing stack", async () => {
    const { demo, inventory, src } = await make();
    demo[0]?.runtime.stopWorkload("demo-shop-web");
    await inventory.refreshNow();
    const item = await src.fetch("stack/docker-example-01/shop", soon());
    expect(item?.content.split("\n").find((l) => l.startsWith("shop-web-1"))).toContain(
      "state exited",
    );
    expect(
      await src.currentVersion(
        { locator: "live:stack/docker-example-01/nope", version: "x", url: null },
        soon(),
      ),
    ).toEqual({ known: false, reason: "gone" });
    expect(
      await src.currentVersion(
        { locator: "live:stack/docker-example-01/shop", version: "t1", url: null },
        soon(),
      ),
    ).toEqual({ known: true, version: "t1" });
  });
});
