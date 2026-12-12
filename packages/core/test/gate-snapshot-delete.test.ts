// Spec 050 T001: the snapshot.delete plan kind (D2): multi-name, destructive, one step per name,
// drift on a name that has gone, and never approvable in chat or by an agent key.
import { PLAN_ACTIONS, planChangeRequestSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { planPayload, planTitle, planVariant } from "../src/app/plan-display.js";
import { isGateError } from "../src/domain/plan.js";
import { type Harness, makeHarness, opCaller, operator, planApproved } from "./support/harness.js";
import { agent, agentCaller } from "./support/harness.js";

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (e) {
    if (isGateError(e)) return e.code;
    throw e;
  }
  return "no error";
};

const seeded = (): Harness => {
  const h = makeHarness();
  h.hv.addSnapshot(101, "snap-a");
  h.hv.addSnapshot(101, "snap-b");
  h.hv.addSnapshot(101, "snap-c");
  return h;
};

describe("snapshot.delete plan", () => {
  it("is a plan action and a VM action that needs a vmid", () => {
    expect(PLAN_ACTIONS).toContain("snapshot.delete");
    const ok = planChangeRequestSchema.safeParse({
      action: "snapshot.delete",
      vmid: 101,
      params: { names: ["snap-a"] },
    });
    expect(ok.success).toBe(true);
    expect(
      planChangeRequestSchema.safeParse({ action: "snapshot.delete", params: { names: ["a"] } })
        .success,
    ).toBe(false);
    expect(
      planChangeRequestSchema.safeParse({
        action: "snapshot.delete",
        vmid: 101,
        params: { names: [] },
      }).success,
    ).toBe(false);
  });

  it("plans one destructive step per name, in order, with no safety step", async () => {
    const h = seeded();
    const p = await h.gate.planChange(opCaller, {
      action: "snapshot.delete",
      vmid: 101,
      params: { names: ["snap-b", "snap-a"] },
    });
    expect(p.destructive).toBe(true);
    expect(p.params).toEqual({ names: ["snap-b", "snap-a"] });
    expect(p.steps.map((s) => [s.index, s.kind, s.params])).toEqual([
      [0, "snapshot.delete", { name: "snap-b" }],
      [1, "snapshot.delete", { name: "snap-a" }],
    ]);
    expect(p.expectedResult).toContain("snap-b");
    expect(p.expectedResult).toMatch(/lost/);
  });

  it("applies each step through the port, in order", async () => {
    const h = seeded();
    const approved = await planApproved(h, "snapshot.delete", 101, { names: ["snap-c", "snap-a"] });
    const done = await h.gate.applyChange(opCaller, approved.id);
    expect(done.outcome).toBe("succeeded");
    expect(done.steps.map((s) => s.status)).toEqual(["succeeded", "succeeded"]);
    expect(h.hv.calls.map((c) => [c.action, c.args])).toEqual([
      ["deleteSnapshot", { name: "snap-c" }],
      ["deleteSnapshot", { name: "snap-a" }],
    ]);
    expect((await h.hv.listSnapshots({ node: "node-a", vmid: 101 })).map((s) => s.name)).toEqual([
      "snap-b",
    ]);
  });

  it("a failed step fails the plan and skips the later names", async () => {
    const h = seeded();
    h.hv.script({ final: "failed", message: "snapshot has children" });
    const approved = await planApproved(h, "snapshot.delete", 101, { names: ["snap-a", "snap-b"] });
    const done = await h.gate.applyChange(opCaller, approved.id);
    expect(done.steps.map((s) => s.status)).toEqual(["failed", "skipped"]);
    expect(done.outcome).toBe("failed");
    expect(done.steps[0]?.message).toContain("children");
  });

  const badParams: [string, unknown][] = [
    ["no names", {}],
    ["empty list", { names: [] }],
    ["not a list", { names: "snap-a" }],
    ["21 names", { names: Array.from({ length: 21 }, (_, i) => `snap-${i}`) }],
    ["a duplicate", { names: ["snap-a", "snap-a"] }],
    ["an invalid name", { names: ["1bad"] }],
    ["a non-string name", { names: [7] }],
  ];
  it.each(badParams)("refuses %s as bad-input", async (_n, params) => {
    const h = seeded();
    expect(
      await codeOf(
        h.gate.planChange(opCaller, {
          action: "snapshot.delete",
          vmid: 101,
          params: params as Record<string, unknown>,
        }),
      ),
    ).toBe("bad-input");
    expect((await h.store.query("plan", {}, { limit: 10 })).items).toHaveLength(0);
  });

  it("accepts 20 names", async () => {
    const h = makeHarness();
    const names = Array.from({ length: 20 }, (_, i) => `snap-${i}`);
    for (const n of names) h.hv.addSnapshot(101, n);
    const p = await h.gate.planChange(opCaller, {
      action: "snapshot.delete",
      vmid: 101,
      params: { names },
    });
    expect(p.steps).toHaveLength(20);
  });

  it("refuses a name that does not exist, with the name", async () => {
    const h = seeded();
    await expect(
      h.gate.planChange(opCaller, {
        action: "snapshot.delete",
        vmid: 101,
        params: { names: ["snap-a", "ghost"] },
      }),
    ).rejects.toMatchObject({ code: "precheck-failed", message: expect.stringContaining("ghost") });
  });

  it("passes a hypervisor precheck refusal through (locked VM, current)", async () => {
    const h = seeded();
    h.hv.precheckResult = () => ({ ok: false, reason: "VM is locked (backup)" });
    await expect(
      h.gate.planChange(opCaller, {
        action: "snapshot.delete",
        vmid: 101,
        params: { names: ["snap-a"] },
      }),
    ).rejects.toMatchObject({ code: "precheck-failed", message: "VM is locked (backup)" });
  });

  it("is unsupported when the hypervisor cannot delete snapshots", async () => {
    const h = seeded();
    h.hv.caps = { ...h.hv.caps, snapshots: { ...h.hv.caps.snapshots, delete: false } };
    expect(
      await codeOf(
        h.gate.planChange(opCaller, {
          action: "snapshot.delete",
          vmid: 101,
          params: { names: ["snap-a"] },
        }),
      ),
    ).toBe("unsupported");
  });

  it("a name that has gone since planning is drift, and nothing is called", async () => {
    const h = seeded();
    const p = await planApproved(h, "snapshot.delete", 101, { names: ["snap-a", "snap-b"] });
    h.hv.snapshots.set(
      101,
      (h.hv.snapshots.get(101) ?? []).filter((s) => s.name !== "snap-b"),
    );
    await expect(h.gate.applyChange(opCaller, p.id)).rejects.toMatchObject({ code: "drift" });
    const after = await h.gate.getPlan(p.id);
    expect(after.status).toBe("invalid");
    expect(after.outcomeMessage).toContain("snapshotPresent");
    expect(h.hv.calls).toHaveLength(0);
  });

  it("an agent can propose it, but cannot approve it", async () => {
    const h = seeded();
    const p = await h.gate.planChange(agentCaller, {
      action: "snapshot.delete",
      vmid: 101,
      params: { names: ["snap-a"] },
    });
    expect(p.requestedBy).toEqual(agent);
    expect(p.destructive).toBe(true);
    expect(await codeOf(h.gate.approve(agent, "Agent", p.id, p.version))).toBe("not-operator");
    expect((await h.gate.getPlan(p.id)).status).toBe("pending");
  });

  it("is destructive, so it cannot be approved via chat; the plan page can", async () => {
    const h = seeded();
    const p = await h.gate.planChange(opCaller, {
      action: "snapshot.delete",
      vmid: 101,
      params: { names: ["snap-a"] },
    });
    await expect(h.gate.approve(operator, "Op", p.id, p.version, { via: "chat" })).rejects.toThrow(
      /plan page/,
    );
    expect((await h.gate.getPlan(p.id)).status).toBe("pending");
    const done = await h.gate.approve(operator, "Op", p.id, p.version, { via: "plan-page" });
    expect(done.status).toBe("approved");
  });

  it("the system actor can propose it and never approve it", async () => {
    const h = seeded();
    const p = await h.gate.planChange(
      { actor: { kind: "system" }, surface: "system" },
      { action: "snapshot.delete", vmid: 101, params: { names: ["snap-a"] } },
    );
    expect(p.status).toBe("pending");
    expect(
      await codeOf(h.gate.approve({ kind: "system" }, "System", p.id, p.version)),
    ).toBe("not-operator");
  });

  it("shows in chat as a compact destructive plan with a loss line", async () => {
    const h = seeded();
    const p = await h.gate.planChange(opCaller, {
      action: "snapshot.delete",
      vmid: 101,
      params: { names: ["snap-a"] },
    });
    expect(planTitle(p)).toMatch(/snapshot/i);
    expect(planVariant(p, 0)).toBe("compact");
    expect(planPayload(p, "compact")).toMatchObject({ destructive: true, variant: "compact" });
  });
});
