// T008: the vm.disk.grow family (spec 062): preview, shrink and ceiling refusal before a plan,
// apply through resizeDisk, task follow (including the synthetic RESIZED ref, D3), audit.
import { describe, expect, it } from "vitest";
import { isGateError, type PlanRecord } from "../src/domain/plan.js";
import type { VmResources } from "../src/ports/hypervisor.js";
import { agentCaller, type Harness, makeHarness, opCaller, operator } from "./support/harness.js";
import { portError } from "./support/stub-hypervisor.js";

const resources = (sizeGiB = 40): VmResources => ({
  ref: { node: "node-a", vmid: 101 },
  cores: 2,
  sockets: 1,
  memoryMiB: 4096,
  balloonMiB: null,
  disks: [
    { id: "scsi0", sizeGiB, storage: "local", bus: "scsi" },
    { id: "scsi1", sizeGiB: 100, storage: "local", bus: "scsi" },
  ],
  devices: [],
  readAt: new Date(0),
});

const setup = (over: Parameters<typeof makeHarness>[0] = {}, caps = true) => {
  const h = makeHarness({ diskCeilingGiB: 200, ...over });
  h.hv.caps = { ...h.hv.caps, resources: caps, resizeDisk: caps };
  h.hv.resources.set(101, resources());
  return h;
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

const grow = (h: Harness, newSizeGiB: unknown, disk: unknown = "scsi0", vmid = 101) =>
  h.gate.planChange(opCaller, {
    action: "vm.disk.grow",
    vmid,
    params: { disk, newSizeGiB } as Record<string, unknown>,
  });

const approvedAndApplied = async (h: Harness, newSizeGiB = 60): Promise<PlanRecord> => {
  const p = await grow(h, newSizeGiB);
  const a = await h.gate.approve(operator, "Op", p.id, p.version);
  return h.gate.applyChange(opCaller, a.id, { waitSec: 5 });
};

describe("vm.disk.grow preview", () => {
  it("shows old and new size and says the guest filesystem is not resized", async () => {
    const h = setup();
    const p = await grow(h, 60);
    expect(p.status).toBe("pending");
    expect(p.action).toBe("vm.disk.grow");
    expect(p.destructive).toBe(false);
    expect(p.vmid).toBe(101);
    expect(p.expectedResult).toContain("scsi0");
    expect(p.expectedResult).toContain("40 GiB");
    expect(p.expectedResult).toContain("60 GiB");
    expect(p.expectedResult).toMatch(/filesystem/i);
    expect(p.params).toEqual({ disk: "scsi0", newSizeGiB: 60, fromSizeGiB: 40 });
    expect(p.steps).toHaveLength(1);
    expect(p.steps[0]?.kind).toBe("vm.disk.grow");
    expect(p.steps[0]?.params).toEqual({ disk: "scsi0", newSizeGiB: 60 });
    expect(h.hv.calls.filter((c) => c.action === "resizeDisk")).toHaveLength(0);
  });

  it("lets an agent propose, but not approve", async () => {
    const h = setup();
    const p = await h.gate.planChange(agentCaller, {
      action: "vm.disk.grow",
      vmid: 101,
      params: { disk: "scsi0", newSizeGiB: 50 },
    });
    expect(await codeOf(h.gate.approve(agentCaller.actor, "x", p.id, p.version))).toBe(
      "not-operator",
    );
  });
});

describe("vm.disk.grow refusals (before a plan exists)", () => {
  it("refuses a shrink and the same size with vm.disk_shrink", async () => {
    const h = setup();
    expect(await codeOf(grow(h, 30))).toBe("vm.disk_shrink");
    expect(await codeOf(grow(h, 40))).toBe("vm.disk_shrink");
    const plans = await h.gate.listPlans({}, { limit: 10 });
    expect(plans.items).toHaveLength(0);
  });

  it("refuses a size above the ceiling with vm.disk_ceiling, accepts the ceiling itself", async () => {
    const h = setup({ diskCeilingGiB: 100 });
    expect(await codeOf(grow(h, 101))).toBe("vm.disk_ceiling");
    expect(await codeOf(grow(h, 100))).toBe("no error");
  });

  it("has no ceiling when none is configured", async () => {
    const h = setup({ diskCeilingGiB: undefined as unknown as number });
    expect(await codeOf(grow(h, 5000))).toBe("no error");
  });

  it("refuses when the adapter cannot resize or report disks", async () => {
    const h = setup({}, false);
    expect(await codeOf(grow(h, 60))).toBe("unsupported");
  });

  it("refuses bad params and an unknown disk or VM", async () => {
    const h = setup();
    expect(await codeOf(grow(h, 60.5))).toBe("bad-input");
    expect(await codeOf(grow(h, "60"))).toBe("bad-input");
    expect(await codeOf(grow(h, 0))).toBe("bad-input");
    expect(await codeOf(grow(h, 60, ""))).toBe("bad-input");
    expect(await codeOf(grow(h, 60, "scsi9"))).toBe("precheck-failed");
    expect(await codeOf(grow(h, 60, "scsi0", 999))).toBe("not-found");
  });
});

describe("vm.disk.grow apply", () => {
  it("resizes through the port and follows the task to success", async () => {
    const h = setup();
    h.hv.script({ runs: 2 });
    const done = await approvedAndApplied(h);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("succeeded");
    expect(done.steps[0]?.status).toBe("succeeded");
    expect(done.steps[0]?.taskRef).toMatch(/^task-/);
    const calls = h.hv.calls.filter((c) => c.action === "resizeDisk");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toEqual({ disk: "scsi0", newSizeGiB: 60 });
    expect(calls[0]?.ref).toEqual({ node: "node-a", vmid: 101 });
  });

  it("treats the synthetic RESIZED ref as an already finished task (D3)", async () => {
    const h = setup();
    h.hv.resizeRef = "RESIZED:node-a:101:scsi0";
    const done = await approvedAndApplied(h);
    expect(done.outcome).toBe("succeeded");
    expect(done.steps[0]?.taskRef).toBe("RESIZED:node-a:101:scsi0");
  });

  it("records a failed task as failed", async () => {
    const h = setup();
    h.hv.script({ final: "failed", message: "resize refused" });
    const done = await approvedAndApplied(h);
    expect(done.outcome).toBe("failed");
    expect(done.steps[0]?.message).toBe("resize refused");
  });

  it("records a port refusal as failed and a lost connection as unknown", async () => {
    const h = setup();
    h.hv.failAction("resizeDisk", portError("Conflict", "locked"));
    expect((await approvedAndApplied(h)).outcome).toBe("failed");
    const h2 = setup();
    h2.hv.failAction("resizeDisk", portError("Unreachable", "gone"));
    expect((await approvedAndApplied(h2)).outcome).toBe("unknown");
  });

  it("is refused when the VM changed since the plan", async () => {
    const h = setup();
    const p = await grow(h, 60);
    const a = await h.gate.approve(operator, "Op", p.id, p.version);
    h.hv.patchVm(101, { configDigest: "digest-changed" });
    expect(await codeOf(h.gate.applyChange(opCaller, a.id))).toBe("drift");
  });

  it("audits the apply outcome like other change families", async () => {
    const h = setup();
    const done = await approvedAndApplied(h);
    const entries = await h.auditEntries();
    const outcome = entries.find((e) => e.tool === "apply_change.outcome");
    expect(outcome?.planId).toBe(done.id);
    expect(outcome?.outcome).toBe("succeeded");
    expect(outcome?.target?.vmid).toBe(101);
  });
});
