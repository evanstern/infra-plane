import { describe, expect, it } from "vitest";
import {
  ERROR_CODES,
  logPageSchema,
  logQuerySchema,
  PLAN_ACTIONS,
  planActionSchema,
  planSchema,
  planTargetSchema,
  runtimeHostStateSchema,
  stackDetailSchema,
  workloadActionParamsSchema,
  workloadFingerprintSchema,
  workloadPlanTargetSchema,
  workloadSchema,
} from "../src/index.js";

const workload = {
  host: "docker-example-01",
  stack: "web",
  id: "c0ffee",
  name: "web-1",
  image: { ref: "example.internal/web:1", digest: null },
  state: "running",
  health: null,
  startedAt: "2026-12-11T10:00:00.000Z",
  restartCount: 0,
  observedAt: "2026-12-11T10:01:00.000Z",
};
const caps = {
  stacks: true,
  volumes: true,
  networks: false,
  health: true,
  logs: true,
  logsFollow: true,
  restart: true,
  stop: true,
};

describe("runtime wire schemas", () => {
  it("accept a workload and refuse an unknown state", () => {
    expect(workloadSchema.safeParse(workload).success).toBe(true);
    expect(workloadSchema.safeParse({ ...workload, state: "weird" }).success).toBe(false);
    expect(workloadSchema.safeParse({ ...workload, image: null }).success).toBe(true);
  });

  it("accept a host state with stack summaries", () => {
    const host = {
      name: "docker-example-01",
      kind: "docker",
      vmid: null,
      capabilities: caps,
      reachable: false,
      readAt: null,
      error: "unreachable",
      stacks: [{ name: "web", workloads: 2, running: 1, notRunning: 1, unhealthy: 0 }],
    };
    expect(runtimeHostStateSchema.safeParse(host).success).toBe(true);
    expect(runtimeHostStateSchema.safeParse({ ...host, vmid: "x" }).success).toBe(false);
  });

  it("leave a stack's volumes and networks absent when not declared", () => {
    const detail = {
      host: "docker-example-01",
      name: "web",
      vmid: 9001,
      reachable: true,
      readAt: "2026-12-11T10:01:00.000Z",
      error: null,
      workloads: [workload],
    };
    const parsed = stackDetailSchema.parse(detail);
    expect("volumes" in parsed).toBe(false);
    expect("networks" in parsed).toBe(false);
  });

  it("accept a log page and bound the log query", () => {
    expect(
      logPageSchema.safeParse({
        lines: [{ at: null, workloadId: "c0ffee", stream: null, text: "hi" }],
        truncated: false,
        searchedLines: 1,
      }).success,
    ).toBe(true);
    expect(logQuerySchema.parse({ tail: "200" }).tail).toBe(200);
    expect(logQuerySchema.safeParse({ tail: "5001" }).success).toBe(false);
    expect(logQuerySchema.safeParse({ since: "yesterday" }).success).toBe(false);
  });

  it("bound the action timeout", () => {
    expect(workloadActionParamsSchema.safeParse({ timeoutSec: 600 }).success).toBe(true);
    expect(workloadActionParamsSchema.safeParse({ timeoutSec: 0 }).success).toBe(false);
    expect(workloadActionParamsSchema.safeParse({ timeoutSec: 601 }).success).toBe(false);
  });
});

describe("workload plans on the wire", () => {
  it("list the two actions after the VM ones", () => {
    expect(PLAN_ACTIONS.slice(7, 9)).toEqual(["workload.restart", "workload.stop"]);
    // Spec 049 adds the drill actions after them; spec 062 vm.disk.grow, spec 058 the stack
    // actions, spec 060 storage.remount, then spec 063 host.patch; spec 074 appends route.sync
    // and dns.sync, spec 076 iac.apply, spec 078 ext.call, spec 119 host.command, spec 110
    // node.updates.refresh, spec 111 cert.renew (last).
    expect(PLAN_ACTIONS.slice(-17)).toEqual([
      "drill.run",
      "drill.cleanup",
      "vm.disk.grow",
      "stack.deploy",
      "stack.rollback",
      "storage.remount",
      "host.patch",
      "route.sync",
      "dns.sync",
      "iac.apply",
      "ext.call",
      "host.command",
      "node.updates.refresh",
      "cert.renew",
      "network.scan",
      "device.adopt",
      "device.ignore",
    ]);
    expect(planActionSchema.safeParse("workload.stop").success).toBe(true);
  });

  it("accept both plan target variants, an old VM target without a kind among them", () => {
    const vm = { adapter: "fake", node: "n", vmid: 9001, name: "vm-example-01" };
    expect(planTargetSchema.safeParse(vm).success).toBe(true);
    expect(planTargetSchema.safeParse({ ...vm, kind: "vm" }).success).toBe(true);
    const wl = {
      kind: "workload",
      host: "docker-example-01",
      stack: "web",
      workloadId: "c0ffee",
      workloadName: "web-1",
      vmid: null,
    };
    expect(planTargetSchema.safeParse(wl).success).toBe(true);
    expect(workloadPlanTargetSchema.safeParse({ ...wl, vmid: 9001 }).success).toBe(true);
    expect(planTargetSchema.safeParse({ ...wl, host: undefined }).success).toBe(false);
  });

  it("accept a workload fingerprint", () => {
    expect(
      workloadFingerprintSchema.safeParse({
        workloadId: "c0ffee",
        imageRef: "example.internal/web:1",
        imageDigest: null,
        state: "running",
        targetCounter: 0,
      }).success,
    ).toBe(true);
  });

  it("accept a whole workload plan with a null top-level vmid", () => {
    const plan = {
      id: "urn:infra-plane:plan:00000000-0000-4000-8000-000000000001",
      version: 1,
      createdAt: "2026-12-11T00:00:00.000Z",
      action: "workload.stop",
      target: {
        kind: "workload",
        host: "docker-example-01",
        stack: "web",
        workloadId: "c0ffee",
        workloadName: "web-1",
        vmid: null,
      },
      vmid: null,
      params: {},
      requestedBy: { kind: "agent", keyId: "key-1" },
      fingerprint: {
        workloadId: "c0ffee",
        imageRef: "example.internal/web:1",
        imageDigest: null,
        state: "running",
        targetCounter: 0,
      },
      steps: [],
      destructive: true,
      expectedResult: "stopped",
      status: "pending",
      expiresAt: "2026-12-11T00:15:00.000Z",
      updatedAt: "2026-12-11T00:00:00.000Z",
      approvalId: null,
      outcome: null,
      outcomeMessage: null,
    };
    expect(planSchema.safeParse(plan).success).toBe(true);
    expect(planSchema.safeParse({ ...plan, vmid: "x" }).success).toBe(false);
  });

  it("add four registry codes after the existing ones (specs 045, 046, 048, 052 and 055 append after them)", () => {
    const keys = Object.keys(ERROR_CODES);
    const at = keys.indexOf("runtime.host_not_found");
    expect(keys.slice(at, at + 4)).toEqual([
      "runtime.host_not_found",
      "runtime.workload_not_found",
      "runtime.unsupported",
      "runtime.unreachable",
    ]);
    expect(ERROR_CODES["runtime.host_not_found"].status).toBe(404);
    expect(ERROR_CODES["runtime.workload_not_found"].status).toBe(404);
    expect(ERROR_CODES["runtime.unsupported"].status).toBe(409);
    expect(ERROR_CODES["runtime.unreachable"].status).toBe(502);
  });
});
