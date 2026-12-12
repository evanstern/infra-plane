// Spec 119 SC5 / D8: agents have no tool that runs a command. `plan_change` refuses the action
// before it reaches the gate, no registered operation takes a command, and the host-actions port
// keeps its one operation.
import { describe, expect, it } from "vitest";
import { operationRegistry } from "../src/app/operations/index.js";
import { planChange } from "../src/app/operations/plans.js";
import { OperationRefusal } from "../src/app/operations/types.js";
import type { Actor } from "../src/index.js";

const agent: Actor = { kind: "agent", keyId: "key-1" } as unknown as Actor;
const operator: Actor = { kind: "operator", subject: "op-1", issuer: "https://idp.test" };

describe("no tool runs a host command", () => {
  it("plan_change refuses host.command for an agent and for an operator, without calling the gate", async () => {
    for (const actor of [agent, operator]) {
      let called = 0;
      const services = {
        gate: {
          planChange: async () => {
            called++;
            return {};
          },
        },
      };
      await expect(
        planChange.run(
          { services, actor } as never,
          {
            action: "host.command",
            host: "vm:101",
            params: { command: "id", timeoutSec: 5, runId: "r", stepIndex: 0 },
          } as never,
        ),
      ).rejects.toBeInstanceOf(OperationRefusal);
      expect(called).toBe(0);
    }
  });

  it("the plan_change description says host.command is not for tools", () => {
    expect(planChange.description).toMatch(
      /host\.command exists only for an operator's runbook run/,
    );
  });

  it("no registered operation id or input field names a command, a shell or exec", () => {
    const ids = operationRegistry.list.map((op) => op.id);
    expect(ids.filter((id) => /command|shell|exec|ssh/i.test(id))).toEqual([]);
    for (const op of operationRegistry.list) {
      if (op.id === "plan_change") continue;
      const fields = Object.keys((op.input as { shape?: Record<string, unknown> }).shape ?? {});
      expect(fields.filter((f) => /^(command|shell|script|cmd)$/i.test(f))).toEqual([]);
    }
  });
});
