import { describe, expect, it } from "vitest";
import { planChange } from "../src/app/operations/plans.js";
import type { Actor } from "../src/index.js";

const agent: Actor = { kind: "agent", keyId: "key-1", name: "demo" } as unknown as Actor;
const operator: Actor = {
  kind: "operator",
  subject: "op-1",
  issuer: "https://issuer.example.internal",
};

const plan = { id: "plan-1", status: "pending", target: { kind: "vm", vmid: 101 }, steps: [] };

const run = (actor: Actor, agentRuns: unknown) =>
  planChange.run(
    { services: { gate: { planChange: async () => plan }, agentRuns }, actor } as never,
    { action: "vm.start", vmid: 101 } as never,
  );

describe("plan_change reports the plan to the run service (spec 060 D1)", () => {
  it("calls recordPlan with the agent's key id and the new plan id", async () => {
    const calls: unknown[][] = [];
    await run(agent, {
      recordPlan: async (...a: unknown[]) => {
        calls.push(a);
        return "run-1";
      },
    });
    expect(calls).toEqual([["key-1", "plan-1"]]);
  });

  it("never fails the plan when recordPlan fails", async () => {
    const out = await run(agent, {
      recordPlan: async () => {
        throw new Error("store down");
      },
    });
    expect(out).toMatchObject({ id: "plan-1" });
  });

  it("does not call recordPlan for an operator, or without a run service", async () => {
    let called = 0;
    await run(operator, {
      recordPlan: async () => {
        called++;
        return null;
      },
    });
    expect(called).toBe(0);
    await expect(run(agent, undefined)).resolves.toMatchObject({ id: "plan-1" });
  });
});
