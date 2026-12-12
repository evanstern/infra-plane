// T006: entity keys map to grouped label selectors and back (spec 061, research R3).
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOG_LABELS,
  entityOfLine,
  type LogWorld,
  parseLogEntityKey,
  placeEntities,
} from "../src/app/logs/mapping.js";

const world: LogWorld = {
  nodes: ["pve-example-01"],
  vms: [{ vmid: 100, name: "vm-docker-example" }],
  hosts: [
    { name: "docker-example-01", vmid: 100 },
    { name: "docker-example-02", vmid: null },
  ],
  stacks: [
    { host: "docker-example-01", name: "shop" },
    { host: "docker-example-02", name: "photos" },
  ],
  workloads: [
    { host: "docker-example-01", id: "abc123", name: "shop-web-1", stack: "shop" },
    { host: "docker-example-02", id: "def456", name: "photos-app-1", stack: "photos" },
  ],
  services: [
    { name: "shop", placement: { stack: "shop" } },
    { name: "dns", placement: { host: "docker-example-02" } },
    { name: "vmsvc", placement: { vmid: 100 } },
    { name: "loose", placement: null },
    { name: "ghost", placement: { stack: "nowhere" } },
  ],
};
const L = DEFAULT_LOG_LABELS;
const sel = (label: string, value: string) => ({ label, value });

describe("parseLogEntityKey", () => {
  it("knows the entity kinds the store can place", () => {
    expect(parseLogEntityKey("service:shop")).toEqual({ kind: "service", name: "shop" });
    expect(parseLogEntityKey("vm:100")).toEqual({ kind: "vm", vmid: 100 });
    expect(parseLogEntityKey("workload:h/c")).toEqual({ kind: "workload", host: "h", id: "c" });
    expect(parseLogEntityKey("bogus:x")).toBeNull();
    expect(parseLogEntityKey("service:")).toBeNull();
  });
});

describe("placeEntities", () => {
  it("places a workload on host and container, as one AND group", () => {
    expect(placeEntities(world, L, ["workload:docker-example-01/abc123"])).toEqual({
      groups: [[sel("host", "docker-example-01"), sel("container_name", "shop-web-1")]],
      unplaced: [],
    });
  });

  it("places a stack on host and project", () => {
    expect(placeEntities(world, L, ["stack:docker-example-01/shop"]).groups).toEqual([
      [sel("host", "docker-example-01"), sel("compose_project", "shop")],
    ]);
  });

  it("places a VM on its runtime hosts and on its own name; a node and a host on the host label", () => {
    expect(placeEntities(world, L, ["vm:100"]).groups).toEqual([
      [sel("host", "docker-example-01")],
      [sel("host", "vm-docker-example")],
    ]);
    expect(placeEntities(world, L, ["node:pve-example-01"]).groups).toEqual([
      [sel("host", "pve-example-01")],
    ]);
    expect(placeEntities(world, L, ["host:docker-example-02"]).groups).toEqual([
      [sel("host", "docker-example-02")],
    ]);
  });

  it("places a service by its catalog placement", () => {
    expect(placeEntities(world, L, ["service:shop"]).groups).toEqual([
      [sel("host", "docker-example-01"), sel("compose_project", "shop")],
    ]);
    expect(placeEntities(world, L, ["service:dns"]).groups).toEqual([
      [sel("host", "docker-example-02")],
    ]);
    expect(placeEntities(world, L, ["service:vmsvc"]).groups).toEqual([
      [sel("host", "docker-example-01")],
      [sel("host", "vm-docker-example")],
    ]);
  });

  it("places an unplaced service by the service label, and a stack the runtime does not show by project", () => {
    expect(placeEntities(world, L, ["service:loose"]).groups).toEqual([[sel("service", "loose")]]);
    expect(placeEntities(world, L, ["service:ghost"]).groups).toEqual([
      [sel("compose_project", "nowhere")],
    ]);
  });

  it("ORs several entities and drops duplicate groups", () => {
    const r = placeEntities(world, L, [
      "host:docker-example-02",
      "service:dns",
      "node:pve-example-01",
    ]);
    expect(r.groups).toEqual([[sel("host", "docker-example-02")], [sel("host", "pve-example-01")]]);
  });

  it("names what it cannot place", () => {
    const r = placeEntities(world, L, [
      "workload:docker-example-09/x",
      "vm:999",
      "service:nope",
      "stack:docker-example-09/s",
      "host:nope",
      "junk",
      "node:pve-example-01",
    ]);
    expect(r.unplaced).toEqual([
      "workload:docker-example-09/x",
      "vm:999",
      "service:nope",
      "stack:docker-example-09/s",
      "host:nope",
      "junk",
    ]);
    expect(r.groups).toEqual([[sel("host", "pve-example-01")]]);
  });

  it("uses the configured label names", () => {
    const r = placeEntities(world, { ...L, host: "node_name", project: "stack" }, [
      "stack:docker-example-01/shop",
    ]);
    expect(r.groups).toEqual([[sel("node_name", "docker-example-01"), sel("stack", "shop")]]);
  });
});

describe("entityOfLine", () => {
  const at = (labels: Record<string, string>) => entityOfLine(world, L, labels);
  it("places a line on the narrowest entity its labels name", () => {
    expect(at({ host: "docker-example-01", container_name: "shop-web-1" })).toBe(
      "workload:docker-example-01/abc123",
    );
    expect(at({ host: "docker-example-01", compose_project: "shop" })).toBe(
      "stack:docker-example-01/shop",
    );
    expect(at({ host: "docker-example-01" })).toBe("vm:100");
    expect(at({ host: "docker-example-02" })).toBe("host:docker-example-02");
    expect(at({ host: "vm-docker-example" })).toBe("vm:100");
    expect(at({ host: "pve-example-01" })).toBe("node:pve-example-01");
  });

  it("falls back to the host when the container or project is unknown, and to null for strangers", () => {
    expect(at({ host: "docker-example-01", container_name: "other" })).toBe("vm:100");
    expect(at({ host: "unknown-host" })).toBeNull();
    expect(at({ container_name: "shop-web-1" })).toBeNull();
    expect(at({})).toBeNull();
  });
});

describe("readLogWorld", () => {
  it("reads nodes and VMs, runtime hosts, stacks and workloads, and the catalog", async () => {
    const { readLogWorld } = await import("../src/app/logs/mapping.js");
    const w = await readLogWorld({
      inventory: {
        snapshot: () => ({
          nodes: [{ name: "pve-example-01" }],
          vms: [{ ref: { vmid: 100 }, name: "v" }],
        }),
      },
      runtime: {
        hosts: () => [{ name: "h", vmid: 100, stacks: [{ name: "s" }] }],
        stack: () => ({ workloads: [{ id: "i", name: "n", stack: "s" }] }),
      } as never,
      catalog: { list: async () => ({ entries: [{ name: "svc", placement: { stack: "s" } }] }) },
    });
    expect(w).toEqual({
      nodes: ["pve-example-01"],
      vms: [{ vmid: 100, name: "v" }],
      hosts: [{ name: "h", vmid: 100 }],
      stacks: [{ host: "h", name: "s" }],
      workloads: [{ host: "h", id: "i", name: "n", stack: "s" }],
      services: [{ name: "svc", placement: { stack: "s" } }],
    });
  });

  it("is empty with no sources, and survives a catalog that throws", async () => {
    const { readLogWorld } = await import("../src/app/logs/mapping.js");
    expect((await readLogWorld({})).hosts).toEqual([]);
    const w = await readLogWorld({
      catalog: {
        list: async () => {
          throw new Error("down");
        },
      },
    });
    expect(w.services).toEqual([]);
  });
});
