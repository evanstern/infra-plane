// T011: the workload action family (spec 044, research R4): plan target, destructive flags,
// prechecks, drift, the synchronous step and its single log line, timeout, agent limits.
import { describe, expect, it } from "vitest";
import { isGateError, isWorkloadTarget, type PlanRecord } from "../src/domain/plan.js";
import type { TaskLogRecord } from "../src/domain/task-log.js";
import { agentCaller, type Harness, makeHarness, opCaller, operator } from "./support/harness.js";
import { createStubRuntime, FULL_CAPS, workload } from "./support/stub-runtime.js";

const H = "docker-example-01";

const setup = (
  vmid: number | null = 9001,
  over: Partial<Parameters<typeof makeHarness>[0]> = {},
) => {
  const rt = createStubRuntime(H, [
    workload(H, "c1", { name: "web-1", stack: "web" }),
    workload(H, "c2", { name: "web-2", stack: "web", state: "exited" }),
  ]);
  const h = makeHarness({ runtimes: new Map([[H, { port: rt, vmid }]]), ...over });
  return { h, rt };
};

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

const plan = (h: Harness, action: string, workloadId = "c1", params?: Record<string, unknown>) =>
  h.gate.planChange(opCaller, {
    action,
    host: H,
    workloadId,
    ...(params ? { params } : {}),
  });

const approved = async (h: Harness, action: string, workloadId = "c1") => {
  const p = await plan(h, action, workloadId);
  return h.gate.approve(operator, "Op", p.id, p.version);
};

const counters = async (h: Harness): Promise<number[]> =>
  (
    await h.store.query<{ id: string; version: number; createdAt: Date; value: number }>(
      "target-counter",
      {},
      { limit: 50 },
    )
  ).items.map((c) => c.value);

describe("workload plan", () => {
  it("builds a restart plan with a workload target, fingerprint and no runtime call", async () => {
    const { h, rt } = setup();
    const p = await plan(h, "workload.restart", "c1", { timeoutSec: 20 });
    expect(p.status).toBe("pending");
    expect(p.action).toBe("workload.restart");
    expect(p.target).toEqual({
      kind: "workload",
      host: H,
      stack: "web",
      workloadId: "c1",
      workloadName: "web-1",
      vmid: 9001,
    });
    expect(p.vmid).toBe(9001);
    expect(p.params).toEqual({ timeoutSec: 20 });
    expect(p.destructive).toBe(false);
    expect(p.fingerprint).toEqual({
      workloadId: "c1",
      imageRef: "registry.example.internal/app:1",
      imageDigest: "sha256:aaa",
      state: "running",
      targetCounter: 0,
    });
    expect(p.steps).toHaveLength(1);
    expect(p.steps[0]).toMatchObject({ kind: "workload.restart", status: "pending" });
    expect(p.expectedResult).toContain("web-1");
    expect(rt.calls).toEqual([]);
    expect(h.hv.calls).toHaveLength(0);
    expect(await counters(h)).toEqual([0]);
  });

  it("marks stop destructive and restart not", async () => {
    const { h } = setup();
    expect((await plan(h, "workload.stop")).destructive).toBe(true);
    expect((await plan(h, "workload.restart")).destructive).toBe(false);
  });

  it("keeps a null vmid for a host not placed on a VM", async () => {
    const { h } = setup(null);
    const p = await plan(h, "workload.restart");
    expect(p.vmid).toBeNull();
    expect(isWorkloadTarget(p.target) && p.target.vmid).toBeNull();
    expect((await h.gate.getPlan(p.id)).vmid).toBeNull();
  });

  it("reads a stored target without kind as a VM", () => {
    const old = { adapter: "stub", node: "node-a", vmid: 9001, name: "demo" };
    expect(isWorkloadTarget(old)).toBe(false);
    expect(isWorkloadTarget({ ...old, kind: "vm" })).toBe(false);
  });

  it("lists a workload plan with the plans of VMs", async () => {
    const { h } = setup();
    await plan(h, "workload.restart");
    await h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    expect((await h.gate.listPlans({}, { limit: 10 })).items).toHaveLength(2);
    expect((await h.gate.listPlans({ vmid: 9001 }, { limit: 10 })).items).toHaveLength(1);
  });
});

describe("workload prechecks", () => {
  it("refuses stop on a workload that is not running, but accepts restart", async () => {
    const { h } = setup();
    expect(await codeOf(plan(h, "workload.stop", "c2"))).toBe("precheck-failed");
    expect((await plan(h, "workload.restart", "c2")).status).toBe("pending");
  });

  it("refuses a missing capability with runtime.unsupported", async () => {
    const { h, rt } = setup();
    rt.caps = { ...FULL_CAPS, stop: false };
    expect(await codeOf(plan(h, "workload.stop"))).toBe("runtime.unsupported");
    expect((await plan(h, "workload.restart")).status).toBe("pending");
    rt.caps = { ...FULL_CAPS, restart: false };
    expect(await codeOf(plan(h, "workload.restart"))).toBe("runtime.unsupported");
  });

  it("refuses an unknown host, an unknown workload and an unreachable host", async () => {
    const { h, rt } = setup();
    expect(
      await codeOf(
        h.gate.planChange(opCaller, { action: "workload.restart", host: "nope", workloadId: "c1" }),
      ),
    ).toBe("runtime.host_not_found");
    expect(await codeOf(plan(h, "workload.restart", "zzz"))).toBe("runtime.workload_not_found");
    rt.failWith = "Unreachable";
    expect(await codeOf(plan(h, "workload.restart"))).toBe("runtime.unreachable");
  });

  it("refuses when the gate has no runtime hosts", async () => {
    const h = makeHarness();
    expect(await codeOf(plan(h, "workload.restart"))).toBe("runtime.host_not_found");
  });

  it("validates input", async () => {
    const { h } = setup();
    expect(
      await codeOf(h.gate.planChange(opCaller, { action: "workload.restart", workloadId: "c1" })),
    ).toBe("bad-input");
    expect(await codeOf(h.gate.planChange(opCaller, { action: "workload.restart", host: H }))).toBe(
      "bad-input",
    );
    expect(await codeOf(plan(h, "workload.restart", "c1", { timeoutSec: 0 }))).toBe("bad-input");
    expect(await codeOf(plan(h, "workload.restart", "c1", { timeoutSec: 601 }))).toBe("bad-input");
  });
});

describe("workload apply", () => {
  it("restarts through the port, with one result line, a counter bump and the audit pair", async () => {
    const { h, rt } = setup();
    const a = await approved(h, "workload.restart");
    const done = await h.gate.applyChange(opCaller, a.id);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    expect(done.steps[0]).toMatchObject({ kind: "workload.restart", status: "succeeded" });
    expect(done.steps[0]?.startedAt).not.toBeNull();
    expect(done.steps[0]?.endedAt).not.toBeNull();
    expect(rt.calls).toEqual([{ action: "restart", id: "c1" }]);
    expect(h.hv.calls).toHaveLength(0);
    expect(await counters(h)).toEqual([1]);

    const log = await h.gate.taskLog(a.id);
    expect(log.lines).toHaveLength(1);
    expect(log.lines[0]?.text).toContain("web-1");
    expect(log.truncated).toBe(false);

    const audit = await h.auditEntries();
    expect(audit.map((x) => x.tool)).toEqual(["apply_change.intent", "apply_change.outcome"]);
    expect(audit.map((x) => x.outcome)).toEqual(["allowed", "succeeded"]);
    // The outcome entry carries the plan's workload target, stack included, not the counter's (D39).
    expect(audit[1]?.target).toMatchObject({
      kind: "workload",
      stack: a.target.kind === "workload" ? a.target.stack : "",
      workloadId: "c1",
    });
    expect(await h.audit.verify()).toEqual({ intact: true });
  });

  it("passes the timeout and stops a running workload", async () => {
    const { h, rt } = setup();
    const p = await plan(h, "workload.stop", "c1", { timeoutSec: 30 });
    const a = await h.gate.approve(operator, "Op", p.id, p.version);
    const done = await h.gate.applyChange(opCaller, a.id);
    expect(done.outcome).toBe("succeeded");
    expect(rt.calls).toEqual([{ action: "stop", id: "c1", timeoutSec: 30 }]);
  });

  it("fails on a definite refusal, with a redacted message and log line", async () => {
    const { h, rt } = setup();
    const a = await approved(h, "workload.restart");
    rt.failActionWith = "Forbidden";
    const done = await h.gate.applyChange(opCaller, a.id);
    expect(done.outcome).toBe("failed");
    expect(done.steps[0]?.status).toBe("failed");
    expect(done.steps[0]?.message).not.toContain("hunter2");
    const rec = await h.store.get<TaskLogRecord>(
      "task-log",
      `urn:infra-plane:task-log:${a.id.split(":").at(-1)}:0`,
    );
    expect(rec?.lines).toHaveLength(1);
    expect(rec?.lines[0]?.text).not.toContain("hunter2");
  });

  it("ends unknown when the host is lost mid-call", async () => {
    const { h, rt } = setup();
    const a = await approved(h, "workload.restart");
    rt.failActionWith = "Unreachable";
    const done = await h.gate.applyChange(opCaller, a.id);
    expect(done.outcome).toBe("unknown");
    expect(done.steps[0]?.status).toBe("unknown");
  });

  it("ends unknown when the call outlives the step deadline", async () => {
    const { h, rt } = setup(9001, { stepDeadlineMs: 20 });
    const a = await approved(h, "workload.restart");
    rt.restart = () => new Promise<void>(() => undefined);
    const done = await h.gate.applyChange(opCaller, a.id, { waitSec: 5 });
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("unknown");
    expect(done.steps[0]?.status).toBe("unknown");
    expect(done.steps[0]?.message).toMatch(/did not finish in time/);
  });
});

describe("workload drift", () => {
  it("refuses and invalidates when the image digest changed", async () => {
    const { h, rt } = setup();
    const a = await approved(h, "workload.restart");
    rt.workloads = rt.workloads.map((w) =>
      w.id === "c1" ? { ...w, image: { ref: w.image?.ref ?? "", digest: "sha256:bbb" } } : w,
    );
    expect(await codeOf(h.gate.applyChange(opCaller, a.id))).toBe("drift");
    expect((await h.gate.getPlan(a.id)).status).toBe("invalid");
    expect(rt.calls).toEqual([]);
  });

  it("refuses when the image reference changed", async () => {
    const { h, rt } = setup();
    const a = await approved(h, "workload.restart");
    rt.workloads = rt.workloads.map((w) =>
      w.id === "c1"
        ? { ...w, image: { ref: "registry.example.internal/app:2", digest: "sha256:aaa" } }
        : w,
    );
    expect(await codeOf(h.gate.applyChange(opCaller, a.id))).toBe("drift");
  });

  it("refuses when the workload is gone", async () => {
    const { h, rt } = setup();
    const a = await approved(h, "workload.restart");
    rt.workloads = [];
    expect(await codeOf(h.gate.applyChange(opCaller, a.id))).toBe("drift");
    expect(rt.calls).toEqual([]);
  });

  it("does not treat a state change as drift", async () => {
    const { h, rt } = setup();
    const a = await approved(h, "workload.restart");
    rt.workloads = rt.workloads.map((w) => (w.id === "c1" ? { ...w, state: "exited" } : w));
    expect((await h.gate.applyChange(opCaller, a.id)).outcome).toBe("succeeded");
  });

  it("refuses the second of two plans on one workload once the first applied (counter)", async () => {
    const { h, rt } = setup();
    const a = await approved(h, "workload.restart");
    const b = await approved(h, "workload.restart");
    expect((await h.gate.applyChange(opCaller, a.id)).outcome).toBe("succeeded");
    expect(await codeOf(h.gate.applyChange(opCaller, b.id))).toBe("drift");
    expect(rt.calls).toHaveLength(1);
  });

  it("counts per workload, not per host", async () => {
    const { h } = setup();
    const a = await approved(h, "workload.restart", "c1");
    const b = await approved(h, "workload.restart", "c2");
    expect((await h.gate.applyChange(opCaller, a.id)).outcome).toBe("succeeded");
    expect((await h.gate.applyChange(opCaller, b.id)).outcome).toBe("succeeded");
  });
});

describe("workload plans and agents", () => {
  it("lets an agent propose but never approve", async () => {
    const { h } = setup();
    const p = await h.gate.planChange(agentCaller, {
      action: "workload.restart",
      host: H,
      workloadId: "c1",
    });
    expect(p.requestedBy).toMatchObject({ kind: "agent" });
    expect(await codeOf(h.gate.approve(agentCaller.actor, "Agent", p.id, p.version))).toBe(
      "not-operator",
    );
    expect(await codeOf(h.gate.applyChange(agentCaller, p.id))).toBe("not-approved");
  });

  it("recovers a workload plan left applying as unknown", async () => {
    const { h } = setup();
    const a = await approved(h, "workload.restart");
    const rec = await h.store.get<PlanRecord & { version: number }>("plan", a.id);
    if (!rec) throw new Error("plan missing");
    await h.store.compareAndSet("plan", a.id, rec.version, { ...rec, status: "applying" } as never);
    expect(await h.gate.recover()).toBe(1);
    const after = await h.gate.getPlan(a.id);
    expect(after.outcome).toBe("unknown");
    expect(after.outcomeMessage).toContain("workload");
  });
});
