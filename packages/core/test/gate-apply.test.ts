import { describe, expect, it } from "vitest";
import type { ApprovalRecord } from "../src/app/gate.js";
import type { PlanRecord } from "../src/domain/plan.js";
import { type Harness, makeHarness, opCaller, operator, planApproved } from "./support/harness.js";
import { portError } from "./support/stub-hypervisor.js";

const counterValue = async (h: Harness): Promise<number[]> =>
  (
    await h.store.query<{ id: string; version: number; createdAt: Date; value: number }>(
      "target-counter",
      {},
      { limit: 50 },
    )
  ).items.map((c) => c.value);

describe("power action happy path", () => {
  it("plan → approve → apply succeeds with approval, counter and audit trail", async () => {
    const h = makeHarness();
    h.hv.script({ runs: 2 });
    const approved = await planApproved(h, "vm.reboot", 101, { timeoutSec: 30 });
    expect(await counterValue(h)).toEqual([0]);

    const done = await h.gate.applyChange(opCaller, approved.id);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    expect(done.steps).toHaveLength(1);
    expect(done.steps[0]).toMatchObject({ kind: "vm.reboot", status: "succeeded" });
    expect(done.steps[0]?.taskRef).toBe("task-1");
    expect(done.steps[0]?.startedAt).not.toBeNull();
    expect(done.steps[0]?.endedAt).not.toBeNull();
    expect(h.hv.calls).toEqual([
      { action: "reboot", ref: { node: "node-a", vmid: 101 }, args: { timeoutSec: 30 } },
    ]);
    expect(await counterValue(h)).toEqual([1]);

    const approvals = (
      await h.store.query<ApprovalRecord>(
        "approval",
        { where: { planId: approved.id } },
        { limit: 5 },
      )
    ).items;
    expect(approvals).toHaveLength(1);
    expect(approvals[0]).toMatchObject({
      decision: "approve",
      planVersion: 1,
      operator: {
        subject: operator.kind === "operator" ? operator.subject : "",
        displayName: "Op",
      },
    });
    expect(approved.approvalId).toBe(approvals[0]?.id);

    const audit = await h.auditEntries();
    expect(audit.map((a) => a.tool)).toEqual(["apply_change.intent", "apply_change.outcome"]);
    expect(audit.map((a) => a.planId)).toEqual([approved.id, approved.id]);
    expect(audit.map((a) => a.outcome)).toEqual(["allowed", "succeeded"]);
    expect(await h.audit.verify()).toEqual({ intact: true });
  });

  it("waitSec=0 returns applying; later reads show applied", async () => {
    const h = makeHarness();
    const release = h.hv.hold();
    const approved = await planApproved(h, "vm.start", 102);
    const first = await h.gate.applyChange(opCaller, approved.id, { waitSec: 0 });
    expect(first.status).toBe("applying");
    expect(first.outcome).toBeNull();
    expect((await h.gate.getPlan(approved.id)).status).toBe("applying");
    release();
    await h.gate.idle();
    const later = await h.gate.getPlan(approved.id);
    expect(later.status).toBe("applied");
    expect(later.outcome).toBe("succeeded");
  });

  it("calls onApplied once with the final plan", async () => {
    const seen: PlanRecord[] = [];
    const h = makeHarness({ onApplied: (p) => seen.push(p) });
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    expect(seen.map((s) => s.status)).toEqual(["applied"]);
  });
});

describe("failures and unknowns", () => {
  it("task failed → outcome failed with the message", async () => {
    const h = makeHarness();
    h.hv.script({ final: "failed", message: "VM quit/powerdown failed" });
    const p = await planApproved(h, "vm.shutdown", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("failed");
    expect(done.steps[0]?.status).toBe("failed");
    expect(done.outcomeMessage).toBe("VM quit/powerdown failed");
    const audit = await h.auditEntries();
    expect(audit.at(-1)).toMatchObject({ tool: "apply_change.outcome", outcome: "failed" });
  });

  it("action call throws Conflict → step failed, outcome failed", async () => {
    const h = makeHarness();
    h.hv.failAction("reboot", portError("Conflict", "VM is locked"));
    const p = await planApproved(h, "vm.reboot", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.steps[0]).toMatchObject({ status: "failed", message: "VM is locked" });
    expect(done.outcome).toBe("failed");
    expect(h.hv.calls).toHaveLength(1);
  });

  it.each([
    ["Unreachable", portError("Unreachable", "connection reset")],
    ["a timeout", new Error("request timed out")],
  ])("action call throws %s → step unknown, outcome unknown, never retried", async (_n, err) => {
    const h = makeHarness();
    h.hv.failAction("reboot", err);
    const p = await planApproved(h, "vm.reboot", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.steps[0]?.status).toBe("unknown");
    expect(done.outcome).toBe("unknown");
    expect(h.hv.calls).toHaveLength(1);
    await h.gate.idle();
    expect(h.hv.calls).toHaveLength(1);
    const audit = await h.auditEntries();
    expect(audit.at(-1)).toMatchObject({ tool: "apply_change.outcome", outcome: "unknown" });
  });

  it("transient taskStatus errors are retried, then ok → succeeded", async () => {
    const h = makeHarness();
    h.hv.script({ errors: 3, runs: 1 });
    const p = await planApproved(h, "vm.reboot", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.outcome).toBe("succeeded");
    expect(h.hv.calls).toHaveLength(1);
  });

  it("a task that never finishes ends unknown after stepDeadlineMs", async () => {
    const h = makeHarness({ stepDeadlineMs: 50 });
    h.hv.script({ never: true });
    const p = await planApproved(h, "vm.reboot", 101);
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.steps[0]?.status).toBe("unknown");
    expect(done.steps[0]?.message).toContain("did not finish");
    expect(done.outcome).toBe("unknown");
    expect(h.hv.calls).toHaveLength(1);
  });
});

describe("rollback", () => {
  it("states the expected result: stopped after a disk-only snapshot, running after a memory one (T080)", async () => {
    const h = makeHarness();
    h.hv.addSnapshot(101, "disk1");
    h.hv.addSnapshot(101, "mem1", true);
    const disk = await h.gate.planChange(opCaller, {
      action: "snapshot.rollback",
      vmid: 101,
      params: { name: "disk1" },
    });
    expect(disk.expectedResult).toMatch(/will be stopped/);
    const mem = await h.gate.planChange(opCaller, {
      action: "snapshot.rollback",
      vmid: 101,
      params: { name: "mem1" },
    });
    expect(mem.expectedResult).toMatch(/resumes running/);
    expect(mem.steps[0]?.params).toMatchObject({ includeMemory: false });
    expect(String(mem.steps[0]?.params.name)).toMatch(/^ip-safety-[0-9a-f]{8}$/);
  });

  it("runs a safety snapshot first, then the rollback", async () => {
    const h = makeHarness();
    h.hv.addSnapshot(101, "snap1");
    const approved = await planApproved(h, "snapshot.rollback", 101, { name: "snap1" });
    expect(approved.destructive).toBe(true);
    expect(approved.steps.map((s) => s.kind)).toEqual(["snapshot.create", "snapshot.rollback"]);
    const done = await h.gate.applyChange(opCaller, approved.id);
    expect(done.outcome).toBe("succeeded");
    expect(done.steps.map((s) => s.status)).toEqual(["succeeded", "succeeded"]);
    expect(h.hv.calls.map((c) => c.action)).toEqual(["createSnapshot", "rollback"]);
    expect(h.hv.calls[0]?.args).toMatchObject({ includeMemory: false });
    expect(String((h.hv.calls[0]?.args as { name?: string } | undefined)?.name)).toMatch(
      /^ip-safety-[0-9a-f]{8}$/,
    );
    expect(h.hv.calls[1]?.args).toEqual({ name: "snap1" });
  });

  it("safety step fails → rollback skipped, outcome failed, rollback never called", async () => {
    const h = makeHarness();
    h.hv.addSnapshot(101, "snap1");
    h.hv.script({ final: "failed", message: "no space" });
    const approved = await planApproved(h, "snapshot.rollback", 101, { name: "snap1" });
    const done = await h.gate.applyChange(opCaller, approved.id);
    expect(done.steps.map((s) => s.status)).toEqual(["failed", "skipped"]);
    expect(done.outcome).toBe("failed");
    expect(h.hv.calls.map((c) => c.action)).toEqual(["createSnapshot"]);
  });

  it("snapshot.create plan succeeds with one step", async () => {
    const h = makeHarness();
    const p = await planApproved(h, "snapshot.create", 101, { name: "snap2" });
    const done = await h.gate.applyChange(opCaller, p.id);
    expect(done.outcome).toBe("succeeded");
    expect(h.hv.calls[0]?.args).toEqual({ name: "snap2", description: "", includeMemory: false });
  });
});

describe("target counter", () => {
  it("two plans on one VM: after the first applies, the second becomes invalid", async () => {
    const h = makeHarness();
    const a = await planApproved(h, "vm.reboot", 101);
    const b = await planApproved(h, "vm.reboot", 101);
    expect((await h.gate.applyChange(opCaller, a.id)).outcome).toBe("succeeded");
    // The VM looks identical, but the counter moved: refused as drift, plan ends invalid.
    await expect(h.gate.applyChange(opCaller, b.id)).rejects.toMatchObject({ code: "drift" });
    const after = await h.gate.getPlan(b.id);
    expect(after.status).toBe("invalid");
    expect(after.outcomeMessage).toContain("targetCounter");
    expect(h.hv.calls).toHaveLength(1);
  });

  it("a plan on another VM is unaffected", async () => {
    const h = makeHarness();
    const a = await planApproved(h, "vm.reboot", 101);
    const b = await planApproved(h, "vm.start", 102);
    await h.gate.applyChange(opCaller, a.id);
    expect((await h.gate.applyChange(opCaller, b.id)).outcome).toBe("succeeded");
  });

  it("the claim itself refuses a moved counter even if the drift read passed", async () => {
    const h = makeHarness();
    const p = await planApproved(h, "vm.reboot", 101);
    // Move the counter after the drift read but before the claim transaction opens.
    const realTransact = h.store.transact.bind(h.store);
    h.store.transact = async (fn) => {
      const rows = (
        await h.store.query<{ id: string; version: number; value: number; createdAt: Date }>(
          "target-counter",
          {},
          { limit: 5 },
        )
      ).items;
      const c = rows[0];
      if (c) {
        await h.store.compareAndSet("target-counter", c.id, c.version, {
          ...c,
          version: c.version + 1,
          value: 9,
        });
      }
      return realTransact(fn);
    };
    await expect(h.gate.applyChange(opCaller, p.id)).rejects.toMatchObject({ code: "invalid" });
    expect((await h.gate.getPlan(p.id)).status).toBe("invalid");
    expect(h.hv.calls).toHaveLength(0);
  });
});
