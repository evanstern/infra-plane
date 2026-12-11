// Spec 042 T002 and T004: the tool phase with a profile scope. A plan_change outside the view's
// kinds is refused and audited; a ui intent is recorded and emitted, never run, never audited.
import type { ToolStepView, UiIntentPart } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  type AuditInput,
  NOT_ALLOWED_ON_VIEW,
  type OperationServices,
  operationRegistry,
  profileOrBase,
  resolveProfileToolSet,
  runToolPhase,
  type ToolCompletion,
  type ToolPhaseScope,
  toolDefinitions,
  wireToolName,
} from "../src/index.js";
import { operator } from "./support/qa-harness.js";
import { createStubLlm } from "./support/stub-llm.js";

const call = (name: string, args: unknown, id = name) => ({ id, name, arguments: args });

const run = async (
  profileId: string,
  script: (step: number) => ToolCompletion,
  scopeOver: Partial<ToolPhaseScope> = {},
) => {
  const entries: AuditInput[] = [];
  const planned: unknown[] = [];
  const services = {
    audit: {
      record: async (i: AuditInput) => {
        entries.push(i);
        return i as never;
      },
    },
    gate: {
      planChange: async (...a: unknown[]) => {
        planned.push(a);
        return { id: "p1" };
      },
      getPlan: async () => {
        throw new Error("no plan");
      },
    },
  } as unknown as OperationServices;
  const profile = profileOrBase(profileId as never);
  const operations = [
    ...resolveProfileToolSet(operationRegistry, profile, { hypervisor: { taskLog: true } })
      .operations,
  ];
  const llm = createStubLlm({ tools: (_r, step) => script(step) });
  const steps: ToolStepView[] = [];
  const intents: UiIntentPart[] = [];
  const out = await runToolPhase({
    llm,
    operations,
    services,
    actor: operator,
    surface: "ui",
    conversationId: "urn:c1",
    turnId: "urn:a1",
    question: "q",
    sourceTitles: [],
    deadline: new Date(Date.now() + 5000),
    clock: () => new Date(),
    emit: (s) => steps.push(s),
    emitIntent: (p) => intents.push(p),
    scope: {
      planKinds: profile.writes.planKinds,
      intents: profile.intents,
      ...scopeOver,
    },
  });
  return { out, entries, planned, intents, llm };
};

const once =
  (...calls: ReturnType<typeof call>[]) =>
  (n: number): ToolCompletion =>
    n === 0 ? { kind: "calls", calls } : { kind: "done" };

describe("plan kinds are scoped to the view (T002)", () => {
  it("refuses a plan_change whose action is not in the profile's kinds, and audits it", async () => {
    const r = await run("inbox", once(call("plan_change", { action: "vm.reboot", vmid: 101 })));
    expect(r.out.steps[0]).toMatchObject({ state: "refused", summary: NOT_ALLOWED_ON_VIEW });
    expect(r.planned).toEqual([]);
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0]).toMatchObject({
      tool: "plan_change",
      outcome: "refused",
      reason: NOT_ALLOWED_ON_VIEW,
      via: "assistant",
    });
  });

  it("lets an action in the profile's kinds through to the gate", async () => {
    const r = await run("inbox", once(call("plan_change", { action: "vm.backup", vmid: 101 })));
    expect(r.planned).toHaveLength(1);
    expect(r.out.steps[0]?.state).not.toBe("refused");
  });

  it("the existing chat refusal of apply_change stays", async () => {
    const r = await run("inbox", once(call("apply_change", { planId: "p1" })));
    expect(r.out.steps[0]).toMatchObject({ state: "refused" });
  });
});

describe("tool names on the wire", () => {
  it("sends ui.filter as ui_filter and reads it back as the operation id", async () => {
    const profile = profileOrBase("timeline" as never);
    const ops = resolveProfileToolSet(operationRegistry, profile, {}).operations;
    const names = toolDefinitions(ops).map((t) => t.name);
    expect(names).toContain("ui_filter");
    for (const n of names) expect(n).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(wireToolName("ui.filter")).toBe("ui_filter");
    const r = await run("timeline", once(call("ui_filter", { field: "entity", value: "vm:101" })));
    expect(r.out.steps[0]).toMatchObject({ operation: "ui.filter", state: "succeeded" });
  });
});
