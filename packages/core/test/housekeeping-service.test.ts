// Spec 110 SC2: the housekeeping service turns facts into checks. The fake host lives in a package
// core cannot depend on, so these tests use a small in-file port.
import { describe, expect, it } from "vitest";
import {
  createHousekeepingService,
  type HostHousekeepingPort,
  type HousekeepingDisk,
  type HousekeepingFirewall,
  type PendingUpdate,
  PortError,
} from "../src/index.js";

const DAY = 86_400_000;

interface Host {
  updates: PendingUpdate[];
  disks: Omit<HousekeepingDisk, "at">[];
  firewall: { cluster: boolean | null; node: boolean | null };
  fail: boolean;
  refuseUpdates: string | null;
  refreshed: number;
}

const upd = (name: string, security: boolean): PendingUpdate => ({
  name,
  currentVersion: "1",
  newVersion: "2",
  security,
});
const disk = (device: string, smart: "passed" | "failed", wearoutPct: number | null) => ({
  device,
  model: "Example",
  kind: "ssd" as const,
  sizeBytes: 1,
  smart,
  wearoutPct,
});

const setup = () => {
  let now = new Date("2026-03-01T00:00:00.000Z");
  const clock = () => now;
  const host: Host = {
    updates: [upd("a", false)],
    disks: [disk("/dev/sda", "passed", 10)],
    firewall: { cluster: true, node: true },
    fail: false,
    refuseUpdates: null,
    refreshed: 0,
  };
  const guard = () => {
    if (host.fail) throw new PortError("Unreachable", "down");
  };
  const port: HostHousekeepingPort = {
    instance: "pve",
    kind: "test",
    capabilities: () => ({ updates: true, disks: true, firewall: true, refreshUpdates: true }),
    listNodes: async () => (guard(), ["node-a"]),
    pendingUpdates: async () => {
      guard();
      if (host.refuseUpdates !== null) throw new PortError("Forbidden", host.refuseUpdates);
      return { packages: host.updates, at: clock() };
    },
    disks: async () => (guard(), host.disks.map((d) => ({ ...d, at: clock() }))),
    firewall: async (): Promise<HousekeepingFirewall> => (
      guard(), { ...host.firewall, at: clock() }
    ),
    refreshUpdates: async () => {
      guard();
      host.refreshed += 1;
      return "task-1";
    },
    taskStatus: async () => ({ status: "ok", exitMessage: null }),
  };
  const service = createHousekeepingService({
    clock,
    instances: [port],
    wearoutPct: 80,
    securityGraceDays: 7,
  });
  return {
    host,
    service,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
    state: async (id: string) =>
      (await (async () => service.node("node-a"))())?.checks.find((c) => c.id.endsWith(id)),
  };
};

describe("housekeeping service checks (spec 110 SC2)", () => {
  it("places checks on the node with the documented ids", async () => {
    const t = setup();
    await t.service.refreshNow();
    const list = await t.service.checkSource().listChecks(new Date());
    expect(list.map((c) => c.id).sort()).toEqual([
      "housekeeping:pve/node-a/disk/sda",
      "housekeeping:pve/node-a/firewall",
      "housekeeping:pve/node-a/updates",
    ]);
    expect(list.every((c) => c.entity === "node:node-a")).toBe(true);
    expect((await t.state("/updates"))?.detail).toBe("1 pending (0 security)");
  });

  it("SMART failed is down", async () => {
    const t = setup();
    t.host.disks = [disk("/dev/sda", "failed", 10)];
    await t.service.refreshNow();
    expect((await t.state("/disk/sda"))?.state).toBe("down");
  });

  it("wearout at the threshold is degraded, below it is up", async () => {
    const t = setup();
    t.host.disks = [disk("/dev/sda", "passed", 80), disk("/dev/sdb", "passed", 79)];
    await t.service.refreshNow();
    expect((await t.state("/disk/sda"))?.state).toBe("degraded");
    expect((await t.state("/disk/sdb"))?.state).toBe("up");
  });

  it("firewall off is degraded", async () => {
    const t = setup();
    t.host.firewall = { cluster: true, node: false };
    await t.service.refreshNow();
    const c = await t.state("/firewall");
    expect(c?.state).toBe("degraded");
    expect(c?.detail).toContain("node firewall is off");
  });

  it("a security update is up inside the grace and degraded after it", async () => {
    const t = setup();
    t.host.updates = [upd("openssl", true), upd("a", false)];
    await t.service.refreshNow();
    expect((await t.state("/updates"))?.state).toBe("up");
    t.advance(7 * DAY);
    await t.service.refreshNow();
    expect((await t.state("/updates"))?.state).toBe("up");
    t.advance(1000);
    await t.service.refreshNow();
    const c = await t.state("/updates");
    expect(c?.state).toBe("degraded");
    expect(c?.detail).toContain("1 security update pending for more than 7 days");
  });

  it("the grace clock restarts for a new version and ends when the update is gone", async () => {
    const t = setup();
    t.host.updates = [upd("openssl", true)];
    await t.service.refreshNow();
    t.advance(8 * DAY);
    t.host.updates = [{ ...upd("openssl", true), newVersion: "3" }];
    await t.service.refreshNow();
    expect((await t.state("/updates"))?.state).toBe("up");
    t.host.updates = [];
    await t.service.refreshNow();
    expect(t.service.node("node-a")?.updates?.securitySince).toBeNull();
  });

  it("a read failure is unknown with a reason, and records no result", async () => {
    const t = setup();
    await t.service.refreshNow();
    t.host.fail = true;
    t.advance(60_000);
    await t.service.refreshNow();
    const v = t.service.node("node-a");
    expect(v?.checks.map((c) => c.state)).toEqual(["unknown", "unknown", "unknown"]);
    expect(v?.checks[0]?.detail).toContain("could not be read (Unreachable)");
    const list = await t.service.checkSource().listChecks(new Date());
    expect(list.every((c) => c.results.length === 1)).toBe(true);
  });

  it("records failing results so the health service can count them", async () => {
    const t = setup();
    t.host.disks = [disk("/dev/sda", "passed", 90)];
    await t.service.refreshNow();
    const list = await t.service.checkSource().listChecks(new Date());
    const d = list.find((c) => c.id.endsWith("/disk/sda"));
    expect(d?.results[0]?.success).toBe(false);
    expect(d?.results[0]?.error).toContain("degraded:");
  });

  it("lists the first 50 packages and says when it cut", async () => {
    const t = setup();
    t.host.updates = Array.from({ length: 60 }, (_, i) =>
      upd(`p${String(i).padStart(2, "0")}`, false),
    );
    await t.service.refreshNow();
    const u = t.service.node("node-a")?.updates;
    expect([u?.pending, u?.packages.length, u?.truncated]).toEqual([60, 50, true]);
  });

  it("finds the port for a node and reads pending updates fresh", async () => {
    const t = setup();
    expect((await t.service.portFor("node-a"))?.port.instance).toBe("pve");
    expect(await t.service.portFor("node-z")).toBeNull();
    t.host.updates = [upd("x", false), upd("y", false)];
    const fresh = await t.service.readPending("node-a", new Date(Date.now() + 5000));
    expect(fresh.packages).toHaveLength(2);
    expect(t.service.node("node-a")?.updates?.pending).toBe(2);
  });

  it("keeps the reason of a refused updates read and still evaluates disks and firewall (spec 128)", async () => {
    const t = setup();
    t.host.refuseUpdates = "the token lacks the example right on /nodes/node-a";
    await t.service.refreshNow();
    const view = t.service.node("node-a");
    expect(view?.updates).toBeNull();
    expect((await t.state("/updates"))?.state).toBe("unknown");
    expect((await t.state("/updates"))?.detail).toBe(
      "the pending updates could not be read: the token lacks the example right on /nodes/node-a",
    );
    expect((await t.state("/disk/sda"))?.state).toBe("up");
    expect((await t.state("/firewall"))?.state).toBe("up");
    expect(view?.disks).toHaveLength(1);
    expect(view?.firewall).toEqual({ cluster: true, node: true });
  });

  it("keeps today's text for a code with no reason", async () => {
    const t = setup();
    t.host.fail = true;
    await t.service.refreshNow();
    t.host.fail = false;
    t.host.refuseUpdates = null;
    await t.service.refreshNow();
    expect((await t.state("/updates"))?.state).toBe("up");
  });
});
