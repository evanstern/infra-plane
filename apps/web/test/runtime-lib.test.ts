// Spec 044, T018/T019: the stack's addresses, pills and top flag.
import type { RuntimeHostState, StackSummary } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  parseStackKey,
  stackAddress,
  stackFlagPill,
  uptimeSec,
  workloadHealthPill,
  workloadStatePill,
} from "../app/lib/runtime";

const host = (reachable = true): RuntimeHostState => ({
  name: "docker-example-01",
  kind: "fake",
  vmid: 9001,
  capabilities: {
    stacks: true,
    volumes: true,
    networks: true,
    health: true,
    logs: true,
    logsFollow: true,
    restart: true,
    stop: true,
  },
  reachable,
  readAt: "2026-12-11T10:00:00Z",
  error: reachable ? null : "connection refused",
  stacks: [],
});
const summary = (over: Partial<StackSummary> = {}): StackSummary => ({
  name: "demo-shop",
  workloads: 2,
  running: 2,
  notRunning: 0,
  unhealthy: 0,
  ...over,
});

describe("stack address", () => {
  it("encodes the host/stack key into one path segment and parses it back", () => {
    expect(stackAddress("docker-example-01", "demo-shop")).toBe(
      "/estate/stacks/docker-example-01%2Fdemo-shop",
    );
    expect(parseStackKey("docker-example-01/demo-shop")).toEqual({
      host: "docker-example-01",
      stack: "demo-shop",
    });
    expect(parseStackKey("nohost")).toBeNull();
    expect(parseStackKey("/x")).toBeNull();
  });
});

describe("workload pills", () => {
  it("maps states and health onto existing families", () => {
    expect(workloadStatePill("running")).toEqual({ family: "VM", state: "running" });
    expect(workloadStatePill("exited")).toEqual({
      family: "VM",
      state: "stopped",
      detail: "exited",
    });
    expect(workloadStatePill("restarting").detail).toBe("restarting");
    expect(workloadHealthPill(null)).toBeNull();
    expect(workloadHealthPill("unhealthy")?.detail).toBe("unhealthy");
  });
});

describe("stack top flag", () => {
  it("is null when every workload runs, stopped when one is not running", () => {
    expect(stackFlagPill(host(), summary())).toBeNull();
    expect(stackFlagPill(host(), summary({ running: 1, notRunning: 1 }))).toEqual({
      family: "VM",
      state: "stopped",
    });
  });
  it("is unhealthy when a workload is, and that outranks stopped; unknown when unreachable", () => {
    expect(
      stackFlagPill(host(), summary({ running: 1, notRunning: 1, unhealthy: 1 }))?.detail,
    ).toBe("unhealthy");
    expect(stackFlagPill(host(false), summary())).toEqual({ family: "VM", state: "unknown" });
  });
});

describe("uptime", () => {
  it("counts from start to the read, only while running", () => {
    const base = { observedAt: "2026-12-11T10:00:00Z" };
    expect(uptimeSec({ ...base, state: "running", startedAt: "2026-12-11T09:00:00Z" })).toBe(3600);
    expect(uptimeSec({ ...base, state: "stopped", startedAt: "2026-12-11T09:00:00Z" })).toBeNull();
    expect(uptimeSec({ ...base, state: "running", startedAt: null })).toBeNull();
  });
});
