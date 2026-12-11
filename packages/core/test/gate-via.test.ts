// Spec 040 T004: approve and reject take an optional `via`, kept on the approval record.
import { describe, expect, it } from "vitest";
import type { ApprovalRecord } from "../src/app/gate.js";
import { makeHarness, opCaller, operator } from "./support/harness.js";

const approvals = async (h: ReturnType<typeof makeHarness>, planId: string) =>
  (await h.store.query<ApprovalRecord>("approval", { where: { planId } }, { limit: 10 })).items;

describe("approval via", () => {
  it("records via on the approval when given, and no key when not", async () => {
    const h = makeHarness();
    const a = await h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    await h.gate.approve(operator, "Op", a.id, a.version, { via: "chat" });
    expect((await approvals(h, a.id))[0]).toMatchObject({ via: "chat", decision: "approve" });

    const b = await h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    await h.gate.approve(operator, "Op", b.id, b.version);
    expect((await approvals(h, b.id))[0]).not.toHaveProperty("via");

    const c = await h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    await h.gate.reject(operator, "Op", c.id, c.version, { via: "chat" });
    expect((await approvals(h, c.id))[0]).toMatchObject({ via: "chat", decision: "reject" });
  });

  it("a destructive plan cannot be approved via chat; the plan page can", async () => {
    const h = makeHarness();
    h.hv.addSnapshot(101, "snap1");
    const p = await h.gate.planChange(opCaller, {
      action: "snapshot.rollback",
      vmid: 101,
      params: { name: "snap1" },
    });
    await expect(h.gate.approve(operator, "Op", p.id, p.version, { via: "chat" })).rejects.toThrow(
      /plan page/,
    );
    expect((await h.gate.getPlan(p.id)).status).toBe("pending");
    const done = await h.gate.approve(operator, "Op", p.id, p.version, { via: "plan-page" });
    expect(done.status).toBe("approved");
  });
});
