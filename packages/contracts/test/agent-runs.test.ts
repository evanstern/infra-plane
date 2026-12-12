import { describe, expect, it } from "vitest";
import {
  addAgentRuntimeRequestSchema,
  isRunFinal,
  RUN_EVENT_TYPES,
  RUN_STATES,
  runEventSchema,
  runSchema,
  startRunRequestSchema,
} from "../src/index.js";

const at = "2026-12-11T10:00:00.000Z";

describe("agent run contracts", () => {
  it("has the six A2A states and three final ones", () => {
    expect(RUN_STATES).toHaveLength(6);
    expect(RUN_STATES.filter(isRunFinal)).toEqual(["completed", "failed", "canceled"]);
  });

  it("parses each member of the closed event union", () => {
    const samples = [
      { type: "status", state: "working" },
      { type: "message", text: "hello" },
      { type: "tool.started", name: "get_vm", arguments: { vmid: 101 } },
      { type: "tool.completed", name: "get_vm", arguments: {}, summary: "ok" },
      { type: "plan.proposed", planId: "plan-1" },
      { type: "error", message: "boom" },
    ];
    expect(samples.map((s) => s.type)).toEqual([...RUN_EVENT_TYPES]);
    for (const [seq, s] of samples.entries()) {
      expect(runEventSchema.parse({ seq, at, ...s })).toMatchObject(s);
    }
  });

  it("refuses an unknown event type", () => {
    expect(runEventSchema.safeParse({ seq: 0, at, type: "thought", text: "x" }).success).toBe(
      false,
    );
  });

  it("parses a run view", () => {
    const run = {
      id: "run-1",
      runtimeId: "rt-1",
      runtimeName: "demo",
      externalRef: null,
      task: "Check vm-example-01",
      contextIds: ["vm:101"],
      state: "submitted",
      startedBy: { kind: "operator", subject: "op", issuer: "https://issuer.example.internal" },
      planIds: [],
      waitingOnPlanId: null,
      toolCalls: 0,
      events: [],
      eventsDropped: 0,
      result: null,
      createdAt: at,
      updatedAt: at,
      finishedAt: null,
    };
    expect(runSchema.parse(run)).toEqual(run);
  });

  it("validates start and add requests", () => {
    expect(startRunRequestSchema.safeParse({ task: "  " }).success).toBe(false);
    expect(startRunRequestSchema.parse({ task: " check " }).task).toBe("check");
    expect(
      startRunRequestSchema.safeParse({ task: "x", contextIds: Array(21).fill("a") }).success,
    ).toBe(false);
    expect(addAgentRuntimeRequestSchema.safeParse({ name: "a", kind: "fake" }).success).toBe(true);
    // The key itself is never accepted: only the name of the variable that holds it.
    expect(
      addAgentRuntimeRequestSchema.safeParse({ name: "a", kind: "hermes", apiKeyEnv: "sk-abc def" })
        .success,
    ).toBe(false);
    expect(
      addAgentRuntimeRequestSchema.safeParse({ name: "a", kind: "hermes", apiKeyEnv: "HERMES_KEY" })
        .success,
    ).toBe(true);
  });
});
