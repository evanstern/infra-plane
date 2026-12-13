import { hostHousekeepingContract } from "@infra-plane/core/test/contract";
import { describe, expect, it } from "vitest";
import { createFakeHousekeeping } from "../src/index.js";

// A fixed clock set at the real now, so the contract's wall-clock deadlines stay meaningful.
const NOW = new Date();
const fixed = () => NOW;
const soon = () => new Date(Date.now() + 5000);

hostHousekeepingContract("housekeeping-fake", async () => ({
  port: createFakeHousekeeping({ clock: fixed }),
  fixtures: {
    node: "node-a",
    missingNode: "node-z",
    update: { name: "libssl3", security: true },
    disk: { device: "/dev/sdb", smart: "passed", wearoutPct: 85 },
    firewall: { cluster: true, node: false },
  },
  unreachable: () => {
    const f = createFakeHousekeeping({ clock: fixed });
    f.control.failWith("Unreachable");
    return f;
  },
  forbidden: () => {
    const f = createFakeHousekeeping({ clock: fixed });
    f.control.failWith("Forbidden");
    return f;
  },
  settle: async (p, task) => ((await p.taskStatus(task)).status === "ok" ? "ok" : "failed"),
  cleanup: async () => {},
}));

describe("housekeeping fake (spec 110 R3)", () => {
  it("serves the demo data on the injected clock", async () => {
    const hk = createFakeHousekeeping({ clock: fixed });
    const u = await hk.pendingUpdates("node-a", soon());
    expect(u.at).toEqual(NOW);
    expect(u.packages.filter((p) => p.security).map((p) => p.name)).toEqual(["libssl3"]);
    const disks = await hk.disks("node-a", soon());
    expect(disks.map((d) => d.wearoutPct)).toEqual([12, 85]);
    expect(disks.every((d) => d.at.getTime() === NOW.getTime())).toBe(true);
    expect((await hk.firewall("node-a", soon())).node).toBe(false);
  });

  it("changes the pending list on refresh", async () => {
    const hk = createFakeHousekeeping({ clock: fixed });
    const before = (await hk.pendingUpdates("node-a", soon())).packages.length;
    await hk.refreshUpdates("node-a");
    expect((await hk.pendingUpdates("node-a", soon())).packages.length).toBe(before + 1);
    expect(hk.control.refreshes).toBe(1);
  });

  it("refuses only the updates read when told to (spec 128)", async () => {
    const hk = createFakeHousekeeping({ clock: fixed });
    hk.control.refuseUpdates("the token lacks the example right");
    const err = await hk.pendingUpdates("node-a", soon()).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "Forbidden", message: "the token lacks the example right" });
    expect((await hk.disks("node-a", soon())).length).toBe(2);
    hk.control.refuseUpdates(null);
    expect((await hk.pendingUpdates("node-a", soon())).packages.length).toBeGreaterThan(0);
  });
});
