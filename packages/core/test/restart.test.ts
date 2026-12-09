import { describe, expect, it } from "vitest";
import type { PlanRecord } from "../src/domain/plan.js";
import { makeHarness, planApproved } from "./support/harness.js";

describe("recover", () => {
  const seedApplying = async (h: ReturnType<typeof makeHarness>) => {
    const approved = await planApproved(h, "snapshot.create", 101, { name: "snap1" });
    const base = approved.steps[0];
    if (!base) throw new Error("no step");
    const applying: PlanRecord = {
      ...approved,
      status: "applying",
      version: approved.version + 1,
      steps: [
        { ...base, index: 0, status: "succeeded" },
        { ...base, index: 1, status: "running" },
        { ...base, index: 2, status: "pending" },
      ],
    };
    h.store.seed("plan", applying);
    return applying;
  };

  it("marks an applying plan applied/unknown, running → unknown, pending → skipped", async () => {
    const h = makeHarness();
    const seeded = await seedApplying(h);
    expect(await h.gate.recover()).toBe(1);

    const p = await h.gate.getPlan(seeded.id);
    expect(p.status).toBe("applied");
    expect(p.outcome).toBe("unknown");
    expect(p.steps.map((s) => s.status)).toEqual(["succeeded", "unknown", "skipped"]);
    expect(p.outcomeMessage).toContain("restarted");

    const audit = await h.auditEntries();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      tool: "gate.recover",
      planId: seeded.id,
      outcome: "unknown",
      actor: { kind: "system" },
      surface: "system",
    });
    expect(h.hv.calls).toHaveLength(0);
  });

  it("a second recover is a no-op", async () => {
    const h = makeHarness();
    await seedApplying(h);
    await h.gate.recover();
    expect(await h.gate.recover()).toBe(0);
    expect(await h.auditEntries()).toHaveLength(1);
    expect(h.hv.calls).toHaveLength(0);
  });

  it("leaves non-applying plans alone", async () => {
    const h = makeHarness();
    const approved = await planApproved(h, "vm.reboot", 101);
    expect(await h.gate.recover()).toBe(0);
    expect((await h.gate.getPlan(approved.id)).status).toBe("approved");
    expect(await h.auditEntries()).toHaveLength(0);
  });
});
