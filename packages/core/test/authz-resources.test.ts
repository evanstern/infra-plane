import { describe, expect, it } from "vitest";
import { planResourceKey } from "../src/app/authz/resources.js";
import type { PlanRecord } from "../src/index.js";

const plan = (target: Record<string, unknown>, vmid: number | null = null) =>
  ({ target, vmid }) as unknown as Pick<PlanRecord, "target" | "vmid">;

describe("planResourceKey", () => {
  it("names the node of a node housekeeping plan (ADR-0093)", () => {
    expect(
      planResourceKey(plan({ kind: "node", adapter: "fake", node: "pve1", name: "pve1" })),
    ).toBe("node:pve1");
  });

  it("falls back to the estate for a node plan without a node", () => {
    expect(planResourceKey(plan({ kind: "node", node: "" }))).toBe("estate");
  });

  it("names the VM of a plan with a vmid and no more specific target", () => {
    expect(planResourceKey(plan({ kind: "vm" }, 101))).toBe("vm:101");
  });

  it("names the device of a device plan and the estate for a scan (ADR-0120)", () => {
    expect(
      planResourceKey(plan({ kind: "discovery", subject: "device", key: "02-00-00-00-00-0a" })),
    ).toBe("device:02-00-00-00-00-0a");
    expect(planResourceKey(plan({ kind: "discovery", subject: "scan", key: "192.0.2.0/24" }))).toBe(
      "estate",
    );
  });
});
