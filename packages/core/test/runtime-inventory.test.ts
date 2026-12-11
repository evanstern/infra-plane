// T009: runtime inventory service — per-host poll, last-good state, change events, stack
// derivation and summaries (spec 044, research R6).
import { describe, expect, it } from "vitest";
import {
  createRuntimeInventoryService,
  type RuntimeInventoryEvent,
} from "../src/app/runtime-inventory.js";
import { createStubRuntime, FULL_CAPS, workload } from "./support/stub-runtime.js";

const H = "docker-example-01";

const setup = (vmid: number | null = 9001) => {
  const rt = createStubRuntime(H, [
    workload(H, "c1", { stack: "web", state: "running" }),
    workload(H, "c2", { stack: "web", state: "exited" }),
    workload(H, "c3", { stack: "db", health: "unhealthy" }),
    workload(H, "c4", { stack: "ungrouped" }),
  ]);
  rt.volumes = [
    { host: H, name: "data", driver: "local", mounts: [{ workloadId: "c3", path: "/var/lib/db" }] },
    { host: H, name: "orphan", driver: "local", mounts: [] },
  ];
  rt.networks = [{ host: H, name: "front", driver: "bridge", workloadIds: ["c1", "c2"] }];
  let now = 1_000_000;
  const timers: { fn: () => void; ms: number; id: number }[] = [];
  let nextId = 1;
  const svc = createRuntimeInventoryService([{ port: rt, vmid }], {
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
  return { rt, svc, timers, advance: (ms: number) => (now += ms) };
};

const events = (svc: ReturnType<typeof setup>["svc"]) => {
  const seen: RuntimeInventoryEvent[] = [];
  svc.subscribe((e) => seen.push(e));
  return seen;
};

describe("runtime inventory", () => {
  it("is empty and unread before the first poll", () => {
    const { svc } = setup();
    expect(svc.hosts()).toHaveLength(1);
    expect(svc.host(H)).toMatchObject({
      name: H,
      kind: "stub",
      vmid: 9001,
      reachable: false,
      readAt: null,
      error: null,
      stacks: [],
    });
  });

  it("reads a host and stamps readAt", async () => {
    const { svc } = setup();
    await svc.refreshNow();
    const h = svc.host(H);
    expect(h?.reachable).toBe(true);
    expect(h?.readAt).toEqual(new Date(1_000_000));
    expect(h?.error).toBeNull();
    expect(h?.capabilities).toEqual(FULL_CAPS);
  });

  it("derives stacks and per-stack summaries", async () => {
    const { svc } = setup();
    await svc.refreshNow();
    expect(svc.host(H)?.stacks).toEqual([
      { name: "db", workloads: 1, running: 1, notRunning: 0, unhealthy: 1 },
      { name: "ungrouped", workloads: 1, running: 1, notRunning: 0, unhealthy: 0 },
      { name: "web", workloads: 2, running: 1, notRunning: 1, unhealthy: 0 },
    ]);
  });

  it("attaches volumes and networks to the stacks that use them, the rest to ungrouped", async () => {
    const { svc } = setup();
    await svc.refreshNow();
    const db = svc.stack(H, "db");
    expect(db?.volumes?.map((v) => v.name)).toEqual(["data"]);
    expect(db?.networks).toEqual([]);
    const web = svc.stack(H, "web");
    expect(web?.networks?.map((n) => n.name)).toEqual(["front"]);
    expect(web?.workloads.map((w) => w.id)).toEqual(["c1", "c2"]);
    expect(svc.stack(H, "ungrouped")?.volumes?.map((v) => v.name)).toEqual(["orphan"]);
    expect(svc.stack(H, "nope")).toBeNull();
    expect(svc.stack("other", "web")).toBeNull();
  });

  it("leaves volumes and networks absent when the host does not declare them", async () => {
    const { svc, rt } = setup();
    rt.caps = { ...FULL_CAPS, volumes: false, networks: false };
    await svc.refreshNow();
    const web = svc.stack(H, "web");
    expect(web).not.toBeNull();
    expect(web?.volumes).toBeUndefined();
    expect(web?.networks).toBeUndefined();
  });

  it("treats Unsupported on volumes as absent, not as unreachable", async () => {
    const { svc, rt } = setup();
    rt.failVolumesWith = "Unsupported";
    await svc.refreshNow();
    expect(svc.host(H)?.reachable).toBe(true);
    expect(svc.stack(H, "web")?.volumes).toBeUndefined();
  });

  it("keeps the last good state with an error when a poll fails", async () => {
    const { svc, rt, advance } = setup();
    await svc.refreshNow();
    rt.failWith = "Unreachable";
    advance(30_000);
    await svc.refreshNow();
    const h = svc.host(H);
    expect(h?.reachable).toBe(false);
    expect(h?.readAt).toEqual(new Date(1_000_000));
    expect(h?.error).toContain("stub failure");
    expect(h?.error).not.toContain("abc123");
    expect(svc.stack(H, "web")?.workloads).toHaveLength(2);
    expect(svc.stack(H, "web")?.reachable).toBe(false);
    rt.failWith = null;
    await svc.refreshNow();
    expect(svc.host(H)).toMatchObject({ reachable: true, error: null });
  });

  it("is unreachable with no data when the first poll fails", async () => {
    const { svc, rt } = setup();
    rt.failWith = "Unreachable";
    await svc.refreshNow();
    expect(svc.host(H)).toMatchObject({ reachable: false, readAt: null, stacks: [] });
  });

  it("publishes workload and reachability changes, and nothing when nothing changed", async () => {
    const { svc, rt, advance } = setup();
    await svc.refreshNow();
    const seen = events(svc);
    advance(1);
    await svc.refreshNow();
    expect(seen).toEqual([]);

    rt.workloads = [
      workload(H, "c1", { stack: "web", state: "exited" }),
      workload(H, "c9", { stack: "web" }),
      ...rt.workloads.filter((w) => ["c3", "c4"].includes(w.id)),
    ];
    await svc.refreshNow();
    const kinds = seen.flatMap((e) => e.changes.map((c) => c.kind)).sort();
    expect(kinds).toEqual(["workload-added", "workload-changed", "workload-removed"]);

    rt.failWith = "Unreachable";
    await svc.refreshNow();
    expect(seen.at(-1)?.changes).toContainEqual({
      kind: "host-reachable",
      host: H,
      reachable: false,
    });
  });

  it("does not treat a new observedAt as a change", async () => {
    const { svc, rt } = setup();
    await svc.refreshNow();
    const seen = events(svc);
    rt.workloads = rt.workloads.map((w) => ({ ...w, observedAt: new Date(5) }));
    await svc.refreshNow();
    expect(seen).toEqual([]);
  });

  it("survives a throwing listener", async () => {
    const { svc, rt } = setup();
    await svc.refreshNow();
    svc.subscribe(() => {
      throw new Error("boom");
    });
    const seen = events(svc);
    rt.workloads = [];
    await svc.refreshNow();
    expect(seen).toHaveLength(1);
  });

  it("joins concurrent refreshes into one poll", async () => {
    const { svc, rt } = setup();
    await Promise.all([svc.refreshNow(), svc.refreshNow()]);
    expect(rt.listCalls).toBe(1);
  });

  it("polls on the interval after start and stops", async () => {
    const { svc, timers, rt } = setup();
    svc.start();
    await svc.refreshNow();
    expect(rt.listCalls).toBe(1);
    expect(timers).toHaveLength(1);
    expect(timers[0]?.ms).toBe(30_000);
    svc.stop();
    expect(timers).toHaveLength(0);
  });

  it("gives the gate a runtimes map with each host's vmid", () => {
    const { svc, rt } = setup(null);
    const m = svc.runtimes();
    expect(m.get(H)).toEqual({ port: rt, vmid: null });
    expect(m.get("other")).toBeUndefined();
  });

  it("refuses duplicate host names", () => {
    const a = createStubRuntime("dup");
    const b = createStubRuntime("dup");
    expect(() =>
      createRuntimeInventoryService([{ port: a }, { port: b }], { clock: () => new Date(0) }),
    ).toThrow(/duplicate/);
  });
});
