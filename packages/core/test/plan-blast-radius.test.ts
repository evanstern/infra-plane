// T005: plan_change stores the blast radius on the plan (spec 055, research R3). The gate's own
// rules do not change: the radius is evidence for the approver, never a precondition.
import type { BlastRadiusView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { planPayload } from "../src/app/plan-display.js";
import { planJson } from "../src/app/surface-views.js";
import { makeHarness, opCaller, operator } from "./support/harness.js";
import { createStubRuntime, workload } from "./support/stub-runtime.js";

const H = "docker-example-01";

const radius = (target: string, action: string): BlastRadiusView => ({
  target: target as BlastRadiusView["target"],
  effect: action === "vm.start" ? "none" : "unavailable",
  entries: [],
  untouched: 4,
  truncated: false,
  complete: true,
  missing: [],
  computedAt: "2026-01-01T00:00:00.000Z",
});

const spy = () => {
  const calls: { entity: string; action: string }[] = [];
  return {
    calls,
    fn: async (entity: string, action: string) => {
      calls.push({ entity, action });
      return radius(entity, action);
    },
  };
};

describe("plan blast radius", () => {
  it("stores the radius of a VM plan, keyed vm:<vmid>", async () => {
    const s = spy();
    const h = makeHarness({ blastRadius: s.fn });
    const p = await h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    expect(s.calls).toEqual([{ entity: "vm:101", action: "vm.reboot" }]);
    expect(p.blastRadius).toEqual(radius("vm:101", "vm.reboot"));
    expect((await h.gate.getPlan(p.id)).blastRadius).toEqual(p.blastRadius);
    expect(planJson(p).blastRadius).toEqual(p.blastRadius);
  });

  it("stores the radius of a workload plan, keyed workload:<host>/<id>", async () => {
    const s = spy();
    const rt = createStubRuntime(H, [workload(H, "c1", { name: "web-1", stack: "web" })]);
    const h = makeHarness({
      runtimes: new Map([[H, { port: rt, vmid: 101 }]]),
      blastRadius: s.fn,
    });
    const p = await h.gate.planChange(opCaller, {
      action: "workload.restart",
      host: H,
      workloadId: "c1",
    });
    expect(s.calls).toEqual([{ entity: `workload:${H}/c1`, action: "workload.restart" }]);
    expect(p.blastRadius?.target).toBe(`workload:${H}/c1`);
  });

  it("is computed once: approving does not recompute it", async () => {
    const s = spy();
    const h = makeHarness({ blastRadius: s.fn });
    const p = await h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    const approved = await h.gate.approve(operator, "Op", p.id, p.version);
    expect(s.calls).toHaveLength(1);
    expect(approved.blastRadius).toEqual(p.blastRadius);
  });

  it("a refused plan computes nothing", async () => {
    const s = spy();
    const h = makeHarness({ blastRadius: s.fn });
    await expect(
      h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 999 }),
    ).rejects.toMatchObject({ code: "not-found" });
    expect(s.calls).toEqual([]);
  });

  it("plans without the option, or when the computation throws, carry no radius", async () => {
    const plain = await makeHarness().gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    expect("blastRadius" in plain).toBe(false);
    const h = makeHarness({
      blastRadius: async () => {
        throw new Error("boom");
      },
    });
    const p = await h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    expect(p.status).toBe("pending");
    expect("blastRadius" in p).toBe(false);
  });

  it("carries the radius into the chat plan block's full payload", async () => {
    const h = makeHarness({ blastRadius: spy().fn });
    const p = await h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    const full = planPayload(p, "full");
    expect(full.variant === "full" && full.blastRadius).toEqual(p.blastRadius);
    const none = makeHarness();
    const q = await none.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    expect("blastRadius" in planPayload(q, "full")).toBe(false);
  });
});
