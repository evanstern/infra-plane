// Spec 091 D2: the entity names the server hands to the Q&A path.
import { createInventoryService } from "@infra-plane/core";
import { createFakeHypervisor } from "@infra-plane/hypervisor-fake";
import { describe, expect, it } from "vitest";
import { buildEntityNames } from "../src/entity-names.js";

describe("buildEntityNames", () => {
  it("lists VM and node names from the inventory", async () => {
    const hv = createFakeHypervisor();
    const inventory = createInventoryService(hv, { clock: () => new Date("2026-03-01T10:00:00Z") });
    await inventory.refreshNow();
    const names = await buildEntityNames({ inventory })();
    const snap = inventory.snapshot();
    expect(snap.vms.length).toBeGreaterThan(0);
    for (const vm of snap.vms) expect(names).toContain(vm.name);
    for (const node of snap.nodes) expect(names).toContain(node.name);
  });

  it("is empty with nothing configured", async () => {
    expect(await buildEntityNames({})()).toEqual([]);
  });

  it("adds catalog service names and their stack and host names; an unreadable catalog adds none", async () => {
    const entry = (name: string, placement: unknown) => ({ name, placement });
    const catalog = {
      list: async () => ({
        entries: [entry("svc-a", { stack: "stack-a" }), entry("svc-b", { host: "host-b" })],
      }),
    };
    const names = await buildEntityNames({ catalog: catalog as never })();
    expect(names).toEqual(["svc-a", "stack-a", "svc-b", "host-b"]);
    const broken = {
      list: async () => {
        throw new Error("down");
      },
    };
    expect(await buildEntityNames({ catalog: broken as never })()).toEqual([]);
  });
});
