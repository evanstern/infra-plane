// Spec 161 T001: the words the stack Overview rows and lines use, and the stack's tab flags.
import { describe, expect, it } from "vitest";
import {
  containerRow,
  reconcileLine,
  stackTabFlags,
  storageLine,
  updateNeeds,
} from "../app/lib/stack-overview";
import { detail, workload } from "./stack-fixtures";

describe("containerRow", () => {
  it("says state, health and uptime in a line", () => {
    const row = containerRow(workload("web", { health: "unhealthy" }));
    expect(row).toMatchObject({ name: "demo-shop-web", state: "running", health: "unhealthy" });
    expect(row.uptime).toBe("1h 0m");
  });
  it("has no health or uptime when there is none", () => {
    const row = containerRow(
      workload("db", { state: "exited", health: null, startedAt: null, restartCount: null }),
    );
    expect(row.health).toBeNull();
    expect(row.uptime).toBeNull();
    expect(row.restarts).toBeNull();
  });
});

describe("storageLine", () => {
  it("counts volumes and networks and says they are all in use", () => {
    const line = storageLine(detail());
    expect(line).toEqual({ title: "1 volume, 1 network", sub: "all in use" });
  });
  it("counts what is not in use", () => {
    const d = detail({
      volumes: [
        { host: "h", name: "a", driver: null, mounts: [] },
        { host: "h", name: "b", driver: null, mounts: [{ workloadId: "web", path: "/x" }] },
      ],
      networks: [],
    });
    expect(storageLine(d)).toEqual({ title: "2 volumes, no networks", sub: "1 not in use" });
  });
  it("names only the section the host declares, and is null when it declares neither", () => {
    expect(storageLine(detail({ networks: undefined }))?.title).toBe("1 volume");
    expect(storageLine(detail({ volumes: undefined, networks: undefined }))).toBeNull();
  });
});

describe("reconcileLine", () => {
  const view = (effective: boolean) => ({
    stack: "h/s",
    setting: null,
    effective,
    source: effective ? ("config" as const) : ("off" as const),
  });
  it("says whether it is on", () => {
    expect(reconcileLine(view(true)).title).toMatch(/^Reconcile is on/);
    expect(reconcileLine(view(false)).title).toBe("Reconcile is off");
  });
});

describe("updateNeeds", () => {
  const u = (id: string, absorbed: boolean) =>
    ({
      id,
      image: "registry.example.internal/web",
      current: "1.2",
      candidate: "1.3",
      updateType: "minor",
      absorbedBy: absorbed ? { planId: "p", stack: "h/s" } : null,
    }) as never;
  it("lists a known update, linking to where it is acted on, and skips one a plan carries", () => {
    const items = updateNeeds([u("a", false), u("b", true)]);
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe("Image update: registry.example.internal/web 1.2 → 1.3");
    expect(items[0]?.href).toBe("/updates?update=a");
  });
});

describe("stackTabFlags", () => {
  it("flags Health for a down or flapping check and Changes for drift", () => {
    const flags = stackTabFlags({
      health: { worst: "down" } as never,
      drift: { declared: "drifted", onHost: null, running: "in-sync" } as never,
      config: null,
    });
    expect(flags.health).toEqual({ family: "Check", state: "down" });
    expect(flags.changes).toEqual({ family: "Drift", state: "drifted" });
  });
  it("flags nothing for up checks, in-sync drift, or no data", () => {
    expect(
      stackTabFlags({
        health: { worst: "up" } as never,
        drift: { declared: "in-sync", onHost: "in-sync", running: "in-sync" } as never,
        config: null,
      }),
    ).toEqual({});
    expect(stackTabFlags({ health: null, drift: null, config: null })).toEqual({});
  });
  it("flags Changes when the latest config check found drift", () => {
    const flags = stackTabFlags({
      health: null,
      drift: null,
      config: { config: { state: "drifted" } } as never,
    });
    expect(flags.changes).toEqual({ family: "Drift", state: "drifted" });
  });
});
