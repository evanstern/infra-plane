// T008: placement of a monitor's names onto entity keys (spec 045, research R7).
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PLACEMENT,
  isWithin,
  type PlacementWorld,
  parentOf,
  parseHealthEntityKey,
  placeCheck,
  placeHost,
} from "../src/app/health-placement.js";

const world: PlacementWorld = {
  vms: [
    { vmid: 9001, name: "demo-web" },
    { vmid: 9002, name: "demo-db" },
  ],
  hosts: [
    { name: "docker-example-01", vmid: 9001 },
    { name: "docker-example-02", vmid: null },
  ],
  stacks: [
    { host: "docker-example-01", name: "shop" },
    { host: "docker-example-01", name: "proxy" },
    { host: "docker-example-02", name: "metrics" },
  ],
  workloads: [
    { host: "docker-example-01", id: "c1", name: "shop-web-1", stack: "shop" },
    { host: "docker-example-02", id: "c9", name: "metrics-prom-1", stack: "metrics" },
  ],
};

describe("entity keys", () => {
  it("parses the grammar and rejects anything else", () => {
    expect(parseHealthEntityKey("vm:9001")).toEqual({ kind: "vm", vmid: 9001 });
    expect(parseHealthEntityKey("node:pve-example")).toEqual({ kind: "node", name: "pve-example" });
    expect(parseHealthEntityKey("host:docker-example-02")).toEqual({
      kind: "host",
      name: "docker-example-02",
    });
    expect(parseHealthEntityKey("stack:docker-example-01/shop")).toEqual({
      kind: "stack",
      host: "docker-example-01",
      name: "shop",
    });
    expect(parseHealthEntityKey("workload:docker-example-01/c1")).toEqual({
      kind: "workload",
      host: "docker-example-01",
      id: "c1",
    });
    expect(parseHealthEntityKey("share:nas-a/media")).toEqual({
      kind: "share",
      instance: "nas-a",
      name: "media",
    });
    for (const bad of [
      "",
      "share:nas-a",
      "share:/media",
      "share:nas-a/",
      "vm:0",
      "vm:abc",
      "vm:-1",
      "stack:nohost",
      "stack:/x",
      "stack:h/",
      "x:y",
      "vm:9001/x",
      "host:",
    ]) {
      expect(parseHealthEntityKey(bad), bad).toBeNull();
    }
  });
});

describe("placing a check", () => {
  it("defaults: group is a runtime host, name is a stack on it", () => {
    expect(placeCheck(world, DEFAULT_PLACEMENT, { group: "docker-example-01", name: "shop" })).toBe(
      "stack:docker-example-01/shop",
    );
    expect(
      placeCheck(world, DEFAULT_PLACEMENT, { group: "docker-example-02", name: "metrics" }),
    ).toBe("stack:docker-example-02/metrics");
  });

  it("falls back to the host itself when no stack matches; a host on a VM is the VM", () => {
    expect(placeCheck(world, DEFAULT_PLACEMENT, { group: "docker-example-01", name: "ssh" })).toBe(
      "vm:9001",
    );
    expect(placeCheck(world, DEFAULT_PLACEMENT, { group: "docker-example-02", name: "ssh" })).toBe(
      "host:docker-example-02",
    );
  });

  it("falls back to a VM by name; matching is case-insensitive", () => {
    expect(placeCheck(world, DEFAULT_PLACEMENT, { group: "DEMO-DB", name: "dns" })).toBe("vm:9002");
  });

  it("group rule vm prefers a VM, and ignore places nothing", () => {
    const w: PlacementWorld = {
      ...world,
      hosts: [...world.hosts, { name: "demo-db", vmid: null }],
    };
    expect(placeCheck(w, DEFAULT_PLACEMENT, { group: "demo-db", name: "x" })).toBe("host:demo-db");
    expect(
      placeCheck(w, { ...DEFAULT_PLACEMENT, group: "vm" }, { group: "demo-db", name: "x" }),
    ).toBe("vm:9002");
    expect(
      placeCheck(world, { ...DEFAULT_PLACEMENT, group: "ignore" }, { group: "demo-db", name: "x" }),
    ).toBeNull();
  });

  it("name rule workload matches a workload by name or id; ignore stays on the host", () => {
    const wl = { ...DEFAULT_PLACEMENT, name: "workload" as const };
    expect(placeCheck(world, wl, { group: "docker-example-01", name: "shop-web-1" })).toBe(
      "workload:docker-example-01/c1",
    );
    expect(placeCheck(world, wl, { group: "docker-example-01", name: "c1" })).toBe(
      "workload:docker-example-01/c1",
    );
    expect(
      placeCheck(
        world,
        { ...DEFAULT_PLACEMENT, name: "ignore" },
        { group: "docker-example-01", name: "shop" },
      ),
    ).toBe("vm:9001");
  });

  it("name rule service is unplaced until services exist", () => {
    expect(
      placeCheck(
        world,
        { ...DEFAULT_PLACEMENT, name: "service" },
        { group: "docker-example-01", name: "shop" },
      ),
    ).toBeNull();
  });

  it("an unknown or missing group is unplaced", () => {
    expect(
      placeCheck(world, DEFAULT_PLACEMENT, { group: "nowhere-example", name: "orphan" }),
    ).toBeNull();
    expect(placeCheck(world, DEFAULT_PLACEMENT, { group: null, name: "x" })).toBeNull();
  });

  it("overrides win and are keyed group/name (or the bare name without a group)", () => {
    const rules = {
      ...DEFAULT_PLACEMENT,
      overrides: {
        "nowhere-example/orphan": "node:pve-example",
        lonely: "vm:9002",
        "g/bad": "not a key",
      },
    };
    expect(placeCheck(world, rules, { group: "nowhere-example", name: "orphan" })).toBe(
      "node:pve-example",
    );
    expect(placeCheck(world, rules, { group: null, name: "lonely" })).toBe("vm:9002");
    // An override that is not an entity key is ignored, not trusted.
    expect(placeCheck(world, rules, { group: "g", name: "bad" })).toBeNull();
  });
});

describe("placing a metrics host", () => {
  it("maps a system name to a runtime host or a VM by name", () => {
    expect(placeHost(world, DEFAULT_PLACEMENT, "docker-example-01")).toBe("vm:9001");
    expect(placeHost(world, DEFAULT_PLACEMENT, "docker-example-02")).toBe("host:docker-example-02");
    expect(placeHost(world, DEFAULT_PLACEMENT, "demo-db")).toBe("vm:9002");
    expect(placeHost(world, DEFAULT_PLACEMENT, "mystery")).toBeNull();
    expect(
      placeHost(
        world,
        { ...DEFAULT_PLACEMENT, overrides: { mystery: "node:pve-example" } },
        "mystery",
      ),
    ).toBe("node:pve-example");
  });
});

describe("the entity tree", () => {
  it("workload, stack, host or VM", () => {
    expect(parentOf(world, "workload:docker-example-01/c1")).toBe("stack:docker-example-01/shop");
    expect(parentOf(world, "stack:docker-example-01/shop")).toBe("vm:9001");
    expect(parentOf(world, "stack:docker-example-02/metrics")).toBe("host:docker-example-02");
    expect(parentOf(world, "vm:9001")).toBeNull();
    expect(parentOf(world, "host:docker-example-02")).toBeNull();
    expect(parentOf(world, "workload:docker-example-01/missing")).toBe("vm:9001");
  });

  it("isWithin walks up to the ancestor, and an entity is within itself", () => {
    expect(isWithin(world, "workload:docker-example-01/c1", "vm:9001")).toBe(true);
    expect(isWithin(world, "workload:docker-example-01/c1", "stack:docker-example-01/shop")).toBe(
      true,
    );
    expect(isWithin(world, "stack:docker-example-01/shop", "stack:docker-example-01/shop")).toBe(
      true,
    );
    expect(isWithin(world, "stack:docker-example-01/shop", "stack:docker-example-01/proxy")).toBe(
      false,
    );
    expect(isWithin(world, "vm:9002", "vm:9001")).toBe(false);
  });
});
