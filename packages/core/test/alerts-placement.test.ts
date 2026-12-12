// T007: placement of alerts (spec 059, research R3).
import { describe, expect, it } from "vitest";
import { placeAlert } from "../src/app/alerts/placement.js";
import type { PlacementWorld } from "../src/app/health-placement.js";

const world: PlacementWorld = {
  vms: [{ vmid: 105, name: "media-example" }],
  hosts: [
    { name: "docker-example-01", vmid: 105 },
    { name: "edge-example", vmid: null },
  ],
  stacks: [{ host: "docker-example-01", name: "shop" }],
  workloads: [],
};

const place = (entityHint: string | null, labels: Record<string, string> = {}) =>
  placeAlert(world, { entityHint, labels });

describe("placeAlert", () => {
  it("takes a valid entity hint as it is, even when the entity is not known", () => {
    expect(place("vm:101")).toBe("vm:101");
    expect(place("stack:example/sync")).toBe("stack:example/sync");
    expect(place("host:edge-example")).toBe("host:edge-example");
  });

  it("ignores an invalid hint and falls through to labels", () => {
    expect(place("not a key", { vmid: "105" })).toBe("vm:105");
    expect(place("vm:abc")).toBeNull();
  });

  it("reads the vmid label", () => {
    expect(place(null, { vmid: "101" })).toBe("vm:101");
    expect(place(null, { vmid: "0" })).toBeNull();
    expect(place(null, { vmid: "x" })).toBeNull();
  });

  it("places an instance or host label through the health placement", () => {
    expect(place(null, { instance: "docker-example-01:9100" })).toBe("vm:105");
    expect(place(null, { host: "edge-example" })).toBe("host:edge-example");
    expect(place(null, { instance: "edge-example.example.internal:9100" })).toBe(
      "host:edge-example",
    );
    expect(place(null, { instance: "media-example" })).toBe("vm:105");
  });

  it("leaves an alert with no usable clue unplaced; never invents an entity", () => {
    expect(place(null)).toBeNull();
    expect(place(null, { instance: "unknown-example:9100" })).toBeNull();
    expect(place(null, { mount: "/" })).toBeNull();
  });

  it("prefers the hint over labels", () => {
    expect(place("vm:7", { vmid: "105" })).toBe("vm:7");
  });
});
