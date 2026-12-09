import { describe, expect, it } from "vitest";
import type { AuditService } from "../src/app/audit-service.js";
import { createGate } from "../src/app/gate.js";
import { makeHarness, opCaller, planApproved } from "./support/harness.js";

describe("intent audit precedes any hypervisor call", () => {
  it("an audit failure on apply_change.intent → applied/failed, steps skipped, no action call", async () => {
    const h = makeHarness();
    const failing: AuditService = {
      verify: () => h.audit.verify(),
      record: async (input) => {
        if (input.tool === "apply_change.intent") throw new Error("audit store down");
        return h.audit.record(input);
      },
    };
    const gate = createGate({
      store: h.store,
      hypervisor: h.hv,
      audit: failing,
      clock: h.now,
      adapter: "stub",
      pollMs: 1,
      sleep: async () => undefined,
    });
    const plan = await gate.planChange(opCaller, {
      action: "snapshot.create",
      vmid: 101,
      params: { name: "snap1" },
    });
    const approved = await gate.approve(opCaller.actor, "Op", plan.id, plan.version);

    const done = await gate.applyChange(opCaller, approved.id);
    expect(done.status).toBe("applied");
    expect(done.outcome).toBe("failed");
    expect(done.steps.every((s) => s.status === "skipped")).toBe(true);
    expect(done.outcomeMessage).toContain("audit");
    expect(h.hv.calls).toHaveLength(0);
    expect(await h.auditEntries()).toHaveLength(0);
    await gate.idle();
    expect(h.hv.calls).toHaveLength(0);
  });

  it("the intent entry is written before the first action call", async () => {
    const h = makeHarness();
    const seenAtCall: number[] = [];
    const realReboot = h.hv.reboot.bind(h.hv);
    h.hv.reboot = async (ref, o) => {
      seenAtCall.push((await h.auditEntries()).length);
      return realReboot(ref, o);
    };
    const p = await planApproved(h, "vm.reboot", 101);
    await h.gate.applyChange(opCaller, p.id);
    expect(seenAtCall).toEqual([1]);
  });
});
