// Spec 173 T009 (D8, SC3): a plan the guard tainted is approved only on the plan page, by an
// operator who reviewed the reasons. Chat, Approve and run and a run approval are refused at the
// gate; a clean plan approves as before; the guard never grants anything.
import { describe, expect, it } from "vitest";
import type { PlanRecord } from "../src/domain/plan.js";
import { isGateError } from "../src/index.js";
import { type Harness, makeHarness, opCaller, operator } from "./support/harness.js";

const TAINT = {
  taint: "tainted",
  reasons: [
    { stage: "tool_result", code: "instruction-in-data", message: "Orders to the assistant." },
  ],
} as never;

const tainted = (h: Harness) =>
  h.gate.planChange({ ...opCaller, taint: TAINT }, { action: "vm.reboot", vmid: 101, params: {} });

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

describe("approving a tainted plan", () => {
  it("is refused with no flag, via chat, via a run, and via chat even with the flag", async () => {
    const h = makeHarness();
    const p = await tainted(h);
    expect(p.taint).toBeDefined();
    const want = "plan.taint-not-reviewed";
    expect(await codeOf(h.gate.approve(operator, "Op", p.id, p.version))).toBe(want);
    expect(await codeOf(h.gate.approve(operator, "Op", p.id, p.version, { via: "chat" }))).toBe(
      want,
    );
    expect(
      await codeOf(
        h.gate.approve(operator, "Op", p.id, p.version, { via: "chat", reviewedTaint: true }),
      ),
    ).toBe(want);
    expect(
      await codeOf(
        h.gate.approve(operator, "Op", p.id, p.version, {
          via: "runbook-run",
          reviewedTaint: true,
        }),
      ),
    ).not.toBe("no error");
    expect((await h.store.get<PlanRecord>("plan", p.id))?.status).toBe("pending");
  });

  it("is approved from the plan page with the reviewed flag", async () => {
    const h = makeHarness();
    const p = await tainted(h);
    const done = await h.gate.approve(operator, "Op", p.id, p.version, {
      via: "plan-page",
      reviewedTaint: true,
    });
    expect(done.status).toBe("approved");
  });

  it("can still be rejected from chat, which only removes a change", async () => {
    const h = makeHarness();
    const p = await tainted(h);
    const done = await h.gate.reject(operator, "Op", p.id, p.version, { via: "chat" });
    expect(done.status).toBe("rejected");
  });

  it("leaves a clean plan as it was", async () => {
    const h = makeHarness();
    const p = await h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101, params: {} });
    expect(p.taint).toBeUndefined();
    const done = await h.gate.approve(operator, "Op", p.id, p.version, { via: "chat" });
    expect(done.status).toBe("approved");
  });
});
