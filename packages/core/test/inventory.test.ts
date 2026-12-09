// T043: inventory cache, staleness rule, diff events and poll cadence. A tiny HypervisorPort stub
// and an injected clock and scheduler keep the tests instant.
import { describe, expect, it } from "vitest";
import {
  createInventoryService,
  type InventoryEvent,
  type InventoryService,
} from "../src/app/inventory.js";
import { PortError } from "../src/ports/errors.js";
import type { HvNode, HypervisorPort, Vm } from "../src/ports/hypervisor.js";

const vm = (vmid: number, status: Vm["status"] = "running", node = "n1"): Vm => ({
  ref: { node, vmid },
  name: `vm-${vmid}`,
  status,
  lock: null,
  cpu: { used: 0, count: 1 },
  memory: { used: 1, max: 2 },
  disk: { used: null, max: 3 },
  uptimeSec: 0,
  configDigest: null,
  observedAt: new Date(0),
});

const setup = () => {
  const state = { nodes: [{ id: "n1", name: "n1", status: "online" }] as HvNode[], vms: [vm(1)] };
  let down = false;
  let calls = 0;
  const hv = {
    listNodes: async () => {
      calls += 1;
      if (down) throw new PortError("Unreachable", "down");
      return state.nodes;
    },
    listVms: async () => {
      if (down) throw new PortError("Unreachable", "down");
      return state.vms.map((v) => ({ ...v, observedAt: new Date(Date.now()) }));
    },
  } as unknown as HypervisorPort;

  let now = 1_000_000;
  const timers: { fn: () => void; ms: number; id: number }[] = [];
  let nextId = 1;
  const svc: InventoryService = createInventoryService(hv, {
    clock: () => new Date(now),
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.push({ fn, ms, id });
      return id;
    },
    clearTimer: (h) => {
      const i = timers.findIndex((t) => t.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  return {
    svc,
    state,
    setDown: (d: boolean) => {
      down = d;
    },
    calls: () => calls,
    advance: (ms: number) => {
      now += ms;
    },
    timers,
    /** Moves the clock by the pending timer's delay, fires it and waits for the poll. */
    tick: async () => {
      const t = timers[0];
      if (!t) throw new Error("no timer pending");
      now += t.ms;
      timers.splice(0, 1);
      t.fn();
      await svc.refreshNow();
    },
  };
};

const events = (svc: InventoryService) => {
  const seen: InventoryEvent[] = [];
  const off = svc.subscribe((e) => seen.push(e));
  return { seen, off };
};

describe("inventory cache", () => {
  it("is empty and stale before the first read, then holds confirmedAt", async () => {
    const t = setup();
    expect(t.svc.snapshot()).toMatchObject({ confirmedAt: null, stale: true, vms: [] });
    await t.svc.refreshNow();
    const snap = t.svc.snapshot();
    expect(snap.stale).toBe(false);
    expect(snap.confirmedAt).toEqual(new Date(1_000_000));
    expect(snap.vms.map((v) => v.ref.vmid)).toEqual([1]);
    expect(snap.nodes).toHaveLength(1);
  });

  it("joins concurrent refreshes into one poll", async () => {
    const t = setup();
    await Promise.all([t.svc.refreshNow(), t.svc.refreshNow(), t.svc.refreshNow()]);
    expect(t.calls()).toBe(1);
  });
});

describe("staleness", () => {
  it("goes stale after 3 consecutive failed polls and keeps the last good data", async () => {
    const t = setup();
    await t.svc.refreshNow();
    t.setDown(true);
    await t.svc.refreshNow();
    expect(t.svc.snapshot().stale).toBe(false);
    await t.svc.refreshNow();
    expect(t.svc.snapshot().stale).toBe(false);
    await t.svc.refreshNow();
    const snap = t.svc.snapshot();
    expect(snap.stale).toBe(true);
    expect(snap.vms).toHaveLength(1);
    expect(snap.confirmedAt).toEqual(new Date(1_000_000));
  });

  it("goes stale 20 s after the last good read even with fewer failures", async () => {
    const t = setup();
    await t.svc.refreshNow();
    t.setDown(true);
    t.advance(19_999);
    await t.svc.refreshNow();
    expect(t.svc.snapshot().stale).toBe(false);
    t.advance(1);
    expect(t.svc.snapshot().stale).toBe(true);
  });

  it("recovers on the next good read and tells subscribers", async () => {
    const t = setup();
    await t.svc.refreshNow();
    const { seen } = events(t.svc);
    t.setDown(true);
    for (let i = 0; i < 3; i++) await t.svc.refreshNow();
    expect(seen.map((e) => e.changes)).toEqual([[{ kind: "stale", stale: true }]]);
    t.setDown(false);
    t.advance(1000);
    await t.svc.refreshNow();
    expect(t.svc.snapshot().stale).toBe(false);
    const last = seen.at(-1);
    expect(last?.changes).toContainEqual({ kind: "stale", stale: false });
    expect(last?.snapshot.stale).toBe(false);
  });

  it("resets the failure count on a good read", async () => {
    const t = setup();
    await t.svc.refreshNow();
    t.setDown(true);
    await t.svc.refreshNow();
    await t.svc.refreshNow();
    t.setDown(false);
    await t.svc.refreshNow();
    t.setDown(true);
    await t.svc.refreshNow();
    await t.svc.refreshNow();
    expect(t.svc.snapshot().stale).toBe(false);
  });
});

describe("diff events", () => {
  it("emits nothing when a poll finds no change", async () => {
    const t = setup();
    await t.svc.refreshNow();
    const { seen } = events(t.svc);
    t.advance(5000);
    await t.svc.refreshNow();
    await t.svc.refreshNow();
    expect(seen).toEqual([]);
  });

  it("reports added, removed and changed VMs and nodes", async () => {
    const t = setup();
    await t.svc.refreshNow();
    const { seen } = events(t.svc);

    t.state.vms = [vm(1, "stopped"), vm(2)];
    t.state.nodes = [
      { id: "n1", name: "n1", status: "offline" },
      { id: "n2", name: "n2", status: "online" },
    ];
    await t.svc.refreshNow();
    const kinds = seen.flatMap((e) => e.changes.map((c) => c.kind)).sort();
    expect(kinds).toEqual(["node-added", "node-changed", "vm-added", "vm-changed"]);
    expect(seen[0]?.snapshot.vms).toHaveLength(2);

    t.state.vms = [vm(2)];
    t.state.nodes = [{ id: "n2", name: "n2", status: "online" }];
    await t.svc.refreshNow();
    const second = seen[1]?.changes.map((c) => c.kind).sort();
    expect(second).toEqual(["node-removed", "vm-removed"]);
  });

  it("does not treat a new observedAt as a change", async () => {
    const t = setup();
    await t.svc.refreshNow();
    const { seen } = events(t.svc);
    t.advance(1);
    await new Promise((r) => setTimeout(r, 2)); // the stub stamps observedAt from the real clock
    await t.svc.refreshNow();
    expect(seen).toEqual([]);
  });

  it("stops delivering after unsubscribe and survives a throwing listener", async () => {
    const t = setup();
    await t.svc.refreshNow();
    t.svc.subscribe(() => {
      throw new Error("boom");
    });
    const { seen, off } = events(t.svc);
    t.state.vms = [vm(1, "stopped")];
    await t.svc.refreshNow();
    expect(seen).toHaveLength(1);
    off();
    t.state.vms = [vm(1, "running")];
    await t.svc.refreshNow();
    expect(seen).toHaveLength(1);
  });
});

describe("poll cadence", () => {
  it("polls every 60 s without subscribers and every 5 s with one", async () => {
    const t = setup();
    t.svc.start();
    await t.svc.refreshNow();
    expect(t.timers.map((x) => x.ms)).toEqual([60_000]);

    const off = t.svc.subscribe(() => {});
    expect(t.timers).toHaveLength(1);
    expect(t.timers[0]?.ms).toBe(5000);

    await t.tick();
    expect(t.timers.map((x) => x.ms)).toEqual([5000]);

    off();
    expect(t.timers).toHaveLength(1);
    expect(t.timers[0]?.ms).toBe(60_000);
    t.advance(30_000); // time passes with no subscriber; a new one pulls the poll forward
    t.svc.subscribe(() => {});
    expect(t.timers.map((x) => x.ms)).toEqual([0]);
  });

  it("keeps the active interval until the last subscriber leaves", async () => {
    const t = setup();
    t.svc.start();
    await t.svc.refreshNow();
    const a = t.svc.subscribe(() => {});
    const b = t.svc.subscribe(() => {});
    a();
    expect(t.timers[0]?.ms).toBe(5000);
    b();
    expect(t.timers[0]?.ms).toBe(60_000);
  });

  it("stop() cancels the timer and start() is idempotent", async () => {
    const t = setup();
    t.svc.start();
    t.svc.start();
    await t.svc.refreshNow();
    expect(t.calls()).toBe(1);
    expect(t.timers).toHaveLength(1);
    t.svc.stop();
    expect(t.timers).toHaveLength(0);
  });
});
