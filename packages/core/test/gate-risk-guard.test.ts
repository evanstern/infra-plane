// Spec 050 T001: the risky-action snapshot guard (D3). Each plan action declares in one table
// whether it is risky; the gate puts a safety step in front of any risky plan, whoever proposed
// it. Rollback is the first user and its steps are unchanged apart from the description.
import { PLAN_ACTIONS, type PlanAction } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { isGateError } from "../src/domain/plan.js";
import { RISKY_ACTIONS } from "../src/domain/risk.js";
import { agentCaller, makeHarness, opCaller, planApproved } from "./support/harness.js";

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

const SAFETY_NAME = /^ip-safety-[0-9a-f]{8}$/;

describe("RISKY_ACTIONS", () => {
  it("declares every plan action, and only snapshot.rollback and host.patch are risky", () => {
    expect(Object.keys(RISKY_ACTIONS).sort()).toEqual([...PLAN_ACTIONS].sort());
    const risky = (Object.keys(RISKY_ACTIONS) as PlanAction[]).filter((a) => RISKY_ACTIONS[a]);
    expect(risky.sort()).toEqual(["host.patch", "snapshot.rollback"]);
  });
});

describe("the guard on rollback", () => {
  it("prepends the safety step, naming the plan, and leaves the rollback step as it was", async () => {
    const h = makeHarness();
    h.hv.addSnapshot(101, "snap1");
    const p = await h.gate.planChange(opCaller, {
      action: "snapshot.rollback",
      vmid: 101,
      params: { name: "snap1" },
    });
    expect(p.params).toEqual({ name: "snap1" });
    expect(p.destructive).toBe(true);
    expect(p.steps.map((s) => [s.index, s.kind])).toEqual([
      [0, "snapshot.create"],
      [1, "snapshot.rollback"],
    ]);
    const safety = p.steps[0]?.params as Record<string, unknown>;
    expect(String(safety.name)).toMatch(SAFETY_NAME);
    expect(safety.includeMemory).toBe(false);
    expect(safety.description).toBe(`infra-plane safety snapshot before plan ${p.id}`);
    expect(p.steps[1]?.params).toEqual({ name: "snap1" });
    expect(p.steps.every((s) => s.status === "pending")).toBe(true);
  });

  it("prechecks the safety step as before, and the rollback", async () => {
    const h = makeHarness();
    h.hv.addSnapshot(101, "snap1");
    const seen: unknown[] = [];
    h.hv.precheckResult = (_ref, action) => {
      seen.push(action);
      return { ok: true };
    };
    const p = await h.gate.planChange(opCaller, {
      action: "snapshot.rollback",
      vmid: 101,
      params: { name: "snap1" },
    });
    const safety = p.steps[0]?.params as Record<string, unknown>;
    expect(seen).toContainEqual({
      kind: "snapshot.create",
      name: safety.name,
      description: `infra-plane safety snapshot before plan ${p.id}`,
      includeMemory: false,
    });
    expect(seen).toContainEqual({ kind: "snapshot.rollback", name: "snap1" });
  });

  it("refuses the plan when the safety snapshot would be refused by the hypervisor", async () => {
    const h = makeHarness();
    h.hv.addSnapshot(101, "snap1");
    h.hv.precheckResult = (_ref, a) =>
      a.kind === "snapshot.create"
        ? { ok: false, reason: "storage does not support snapshots" }
        : { ok: true };
    await expect(
      h.gate.planChange(opCaller, {
        action: "snapshot.rollback",
        vmid: 101,
        params: { name: "snap1" },
      }),
    ).rejects.toMatchObject({
      code: "precheck-failed",
      message: expect.stringContaining("storage"),
    });
  });

  it("applies the safety step first whoever proposed the plan", async () => {
    const h = makeHarness();
    h.hv.addSnapshot(101, "snap1");
    const p = await h.gate.planChange(agentCaller, {
      action: "snapshot.rollback",
      vmid: 101,
      params: { name: "snap1" },
    });
    expect(p.steps.map((s) => s.kind)).toEqual(["snapshot.create", "snapshot.rollback"]);
    const approved = await planApproved(h, "snapshot.rollback", 101, { name: "snap1" });
    const done = await h.gate.applyChange(opCaller, approved.id);
    expect(done.outcome).toBe("succeeded");
    expect(h.hv.calls.map((c) => c.action)).toEqual(["createSnapshot", "rollback"]);
    expect((h.hv.calls[0]?.args as { description?: string } | undefined)?.description).toBe(
      `infra-plane safety snapshot before plan ${approved.id}`,
    );
  });
});

describe("the guard on a test-only risky kind", () => {
  const risk = { ...RISKY_ACTIONS, "vm.reboot": true } as Record<PlanAction, boolean>;

  it("gives vm.reboot the safety step without any code of its own", async () => {
    const h = makeHarness({ risk });
    const p = await h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    expect(p.steps.map((s) => [s.index, s.kind])).toEqual([
      [0, "snapshot.create"],
      [1, "vm.reboot"],
    ]);
    expect(String(p.steps[0]?.params.name)).toMatch(SAFETY_NAME);
    expect(p.steps[0]?.params.description).toBe(`infra-plane safety snapshot before plan ${p.id}`);
    expect(p.destructive).toBe(false);
    const approved = await h.gate.approve(
      { kind: "operator", subject: "op-1", issuer: "https://idp.test" },
      "Op",
      p.id,
      p.version,
    );
    const done = await h.gate.applyChange(opCaller, approved.id);
    expect(done.outcome).toBe("succeeded");
    expect(h.hv.calls.map((c) => c.action)).toEqual(["createSnapshot", "reboot"]);
  });

  it("a failed safety step skips the risky step", async () => {
    const h = makeHarness({ risk });
    h.hv.script({ final: "failed", message: "no space" });
    const p = await h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 });
    const op = { kind: "operator", subject: "op-1", issuer: "https://idp.test" } as const;
    const ok = await h.gate.approve(op, "Op", p.id, p.version);
    const done = await h.gate.applyChange(opCaller, ok.id);
    expect(done.outcome).toBe("failed");
    expect(h.hv.calls.map((c) => c.action)).toEqual(["createSnapshot"]);
  });

  it("is refused at plan time when the hypervisor cannot take a snapshot", async () => {
    const h = makeHarness({ risk });
    h.hv.caps = { ...h.hv.caps, snapshots: { ...h.hv.caps.snapshots, create: false } };
    await expect(
      h.gate.planChange(opCaller, { action: "vm.reboot", vmid: 101 }),
    ).rejects.toMatchObject({
      code: "unsupported",
      message: "this change needs a safety snapshot, and the hypervisor cannot take one",
    });
    expect((await h.store.query("plan", {}, { limit: 10 })).items).toHaveLength(0);
  });

  it("is refused at plan time for a target that is not a VM", async () => {
    const h = makeHarness({ risk: { ...RISKY_ACTIONS, "workload.restart": true } });
    expect(
      await codeOf(
        h.gate.planChange(opCaller, {
          action: "workload.restart",
          host: "host-1",
          workloadId: "w1",
        }),
      ),
    ).toBe("unsupported");
  });
});

describe("no other built action gets a safety step", () => {
  it("plans every other VM action with exactly the steps it always had", async () => {
    const h = makeHarness();
    h.hv.addSnapshot(101, "snap1");
    const cases: [PlanAction, Record<string, unknown> | undefined, string[]][] = [
      ["vm.start", undefined, ["vm.start"]],
      ["vm.shutdown", undefined, ["vm.shutdown"]],
      ["vm.reboot", undefined, ["vm.reboot"]],
      ["snapshot.create", { name: "plain" }, ["snapshot.create"]],
      ["snapshot.delete", { names: ["snap1"] }, ["snapshot.delete"]],
    ];
    for (const [action, params, kinds] of cases) {
      const vmid = action === "vm.start" ? 102 : 101;
      const p = await h.gate.planChange(opCaller, {
        action,
        vmid,
        ...(params ? { params } : {}),
      });
      expect(p.steps.map((s) => s.kind)).toEqual(kinds);
      expect(RISKY_ACTIONS[action]).toBe(false);
    }
  });
});
