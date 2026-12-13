// Spec 040: plans proposed in chat. T001 (AC #1): plan_change is in the chat set, apply_change
// never is, and the tool phase refuses it by id and by effect, audited as refused. T002: the plan
// display. T003: the raw change. T006: no chat path approves, applies or records a restore proof.
import { displayPartSchema, planRawChangeSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  CHAT_BASE_TOOL_SET,
  createRegistry,
  defineOperation,
  operationRegistry,
  resolveToolSet,
  type ToolSet,
  toolSets,
} from "../src/app/operations/index.js";
import { planRawChange } from "../src/app/plan-display.js";
import type { QaEvent } from "../src/app/qa.js";
import {
  CAPABILITIES_RULE,
  PLAN_RULE,
  SYSTEM_PROMPT,
  TOOL_OUTPUT_RULE,
} from "../src/app/qa-prompts.js";
import { answerView } from "../src/app/qa-review.js";
import { isRefusedInChat, NOT_CALLABLE_FROM_CHAT } from "../src/app/qa-tools.js";
import type { PlanRecord } from "../src/domain/plan.js";
import { ask, operator, readAnswer } from "./support/qa-harness.js";
import { callsOf, setupToolTurn } from "./support/tool-turn.js";

const reboot = { name: "plan_change", arguments: { action: "vm.reboot", vmid: 101 } };
const apply = (planId: string) => ({ name: "apply_change", arguments: { planId } });

const plansOf = async (t: ReturnType<typeof setupToolTurn>): Promise<PlanRecord[]> =>
  (await t.h.store.query<PlanRecord>("plan", {}, { limit: 100 })).items;

describe("AC #1: the chat set", () => {
  it("holds plan_change and no chat or agent set holds apply_change by default", () => {
    expect(CHAT_BASE_TOOL_SET.operations).toContain("plan_change");
    expect(CHAT_BASE_TOOL_SET.operations).not.toContain("apply_change");
    // Sets an agent key can name are not chat sets; the chat's own set is CHAT_BASE_TOOL_SET.
    expect(toolSets.has(CHAT_BASE_TOOL_SET.id)).toBe(false);
    const resolved = resolveToolSet(operationRegistry, CHAT_BASE_TOOL_SET, {
      hypervisor: { taskLog: true },
    });
    expect(resolved.map((o) => o.id)).not.toContain("apply_change");
    // Of the change operations, only plan_change reaches the chat.
    expect(resolved.filter((o) => o.effect === "change").map((o) => o.id)).toEqual(["plan_change"]);
  });

  it("isRefusedInChat refuses apply_change by id and any other change operation by effect", () => {
    const otherChange = defineOperation({
      id: "restart_service",
      description: "x",
      input: z.object({}),
      effect: "change",
      run: async () => ({}),
    });
    expect(isRefusedInChat("apply_change", undefined)).toBe(true);
    expect(isRefusedInChat("restart_service", otherChange)).toBe(true);
    expect(isRefusedInChat("plan_change", operationRegistry.get("plan_change"))).toBe(false);
    expect(isRefusedInChat("list_vms", operationRegistry.get("list_vms"))).toBe(false);
  });
});

describe("AC #1: the tool phase refuses apply_change", () => {
  it("a scripted apply_change call is refused and audited as refused; no plan applies", async () => {
    const t = setupToolTurn({ script: [callsOf(reboot)] });
    const first = await ask(t.h, "reboot vm-example-01");
    const [plan] = await plansOf(t);
    expect(plan?.status).toBe("pending");
    // A second turn where the model tries to apply the plan it just made.
    const t2 = setupToolTurn({ script: [callsOf(apply(plan?.id ?? "x"))] });
    const second = await ask(t2.h, "apply it");
    const rec = await readAnswer(t2.h, second.claim.answer.id);
    expect(rec.toolCalls?.map((s) => [s.operation, s.state, s.summary])).toEqual([
      ["apply_change", "refused", NOT_CALLABLE_FROM_CHAT],
    ]);
    const entries = (await t2.auditEntries()).filter((e) => e.tool === "apply_change");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      outcome: "refused",
      reason: NOT_CALLABLE_FROM_CHAT,
      via: "assistant",
      conversationId: second.claim.conversation.id,
      turnId: second.claim.answer.id,
      planId: plan?.id,
    });
    expect(first.claim.answer.id).not.toBe(second.claim.answer.id);
  });

  it("holds with a misconfigured set that names apply_change", async () => {
    const bad: ToolSet = {
      id: "chat.misconfigured",
      operations: ["plan_change", "get_plan", "apply_change"],
    };
    const t = setupToolTurn({ script: [callsOf(reboot)], toolSet: bad });
    // Make the plan first through the gate, approved by an operator, so only the chat refusal
    // stands between the call and an apply.
    const p = await t.gate.planChange({ actor: operator, surface: "ui" }, reboot.arguments);
    await t.gate.approve(operator, "Op", p.id, p.version);
    const t2 = setupToolTurn({ script: [callsOf(apply(p.id))], toolSet: bad });
    // t2 has its own store; copy the approved plan in so the apply could succeed if it ran.
    const stored = await t.h.store.get<PlanRecord>("plan", p.id);
    if (!stored) throw new Error("no plan");
    await t2.h.store.put("plan", stored as never);
    const out = await ask(t2.h, "apply it");
    const rec = await readAnswer(t2.h, out.claim.answer.id);
    expect(rec.toolCalls?.[0]).toMatchObject({ operation: "apply_change", state: "refused" });
    expect((await t2.gate.getPlan(p.id)).status).toBe("approved");
    const entries = (await t2.auditEntries()).filter((e) => e.tool === "apply_change");
    expect(entries.map((e) => e.outcome)).toEqual(["refused"]);
  });

  it("refuses by effect: a registered change operation the set names never runs", async () => {
    let ran = false;
    const sneaky = defineOperation({
      id: "restart_service",
      description: "restarts a service",
      input: z.object({}),
      effect: "change",
      run: async () => {
        ran = true;
        return {};
      },
    });
    const registry = createRegistry([...operationRegistry.list, sneaky]);
    const set: ToolSet = { id: "chat.misconfigured", operations: ["restart_service"] };
    const t = setupToolTurn({
      script: [callsOf({ name: "restart_service", arguments: {} })],
      registry,
      toolSet: set,
    });
    const out = await ask(t.h, "restart it");
    const rec = await readAnswer(t.h, out.claim.answer.id);
    expect(rec.toolCalls?.[0]).toMatchObject({ operation: "restart_service", state: "refused" });
    expect(ran).toBe(false);
    const entries = (await t.auditEntries()).filter((e) => e.tool === "restart_service");
    expect(entries.map((e) => [e.outcome, e.reason])).toEqual([
      ["refused", NOT_CALLABLE_FROM_CHAT],
    ]);
  });

  it("apply_change is refused even when the set does not name it", async () => {
    const t = setupToolTurn({ script: [callsOf(apply("urn:infra-plane:plan:x"))] });
    const out = await ask(t.h, "apply it");
    const rec = await readAnswer(t.h, out.claim.answer.id);
    expect(rec.toolCalls?.[0]?.state).toBe("refused");
  });
});

describe("plan_change from chat", () => {
  it("creates a pending plan requested by the asking operator, audited via assistant", async () => {
    const t = setupToolTurn({ script: [callsOf(reboot)] });
    const out = await ask(t.h, "reboot vm-example-01");
    const [plan] = await plansOf(t);
    expect(plan).toMatchObject({ status: "pending", action: "vm.reboot", requestedBy: operator });
    const entries = (await t.auditEntries()).filter((e) => e.tool === "plan_change");
    expect(entries.map((e) => e.outcome)).toEqual(["allowed", "succeeded"]);
    expect(entries[0]).toMatchObject({
      via: "assistant",
      actor: operator,
      conversationId: out.claim.conversation.id,
      turnId: out.claim.answer.id,
    });
    expect(entries[1]?.planId).toBe(plan?.id);
  });
});

// ---- T002: the plan display ---------------------------------------------------------------

const displaysOf = (events: readonly QaEvent[]) =>
  events.flatMap((e) => (e.type === "display" ? [e.data] : []));
const rollback = (name: string) => ({
  name: "plan_change",
  arguments: { action: "snapshot.rollback", vmid: 101, params: { name } },
});

describe("T002: the plan display", () => {
  it("a created plan shows itself with no show call; the first plan is the full variant", async () => {
    const t = setupToolTurn({ script: [callsOf(reboot)] });
    const out = await ask(t.h, "reboot vm-example-01");
    const [plan] = await plansOf(t);
    const parts = displaysOf(out.events);
    expect(parts).toHaveLength(1);
    expect(displayPartSchema.safeParse(parts[0]).success).toBe(true);
    expect(parts[0]).toMatchObject({
      kind: "plan",
      handle: "S1",
      openFullSize: `/plans/${encodeURIComponent(plan?.id ?? "")}`,
      payload: {
        variant: "full",
        planId: plan?.id,
        version: 1,
        status: "pending",
        action: "vm.reboot",
        title: "Reboot vm-example-01",
        destructive: false,
        proposedBy: operator,
        via: "assistant",
      },
    });
    // After the sentences, and the record keeps it.
    const types = out.events.map((e) => e.type);
    expect(types.indexOf("display")).toBeGreaterThan(types.lastIndexOf("sentence"));
    const rec = await readAnswer(t.h, out.claim.answer.id);
    expect(rec.displays).toEqual(parts);
    expect(answerView(rec).displays).toEqual(parts);
  });

  it("is built from the stored plan, not from the model's arguments", async () => {
    const t = setupToolTurn({
      script: [
        callsOf({
          name: "plan_change",
          arguments: {
            action: "vm.reboot",
            vmid: 101,
            params: { timeoutSec: 30 },
            title: "Totally safe",
            payload: { variant: "full" },
          },
        }),
      ],
    });
    const out = await ask(t.h, "reboot");
    const [plan] = await plansOf(t);
    const [part] = displaysOf(out.events);
    expect(part?.payload).toMatchObject({
      title: "Reboot vm-example-01",
      expectedResult: plan?.expectedResult,
      expiresAt: plan?.expiresAt,
    });
    expect(JSON.stringify(part)).not.toContain("Totally safe");
  });

  it("further plans are rows; a destructive plan is compact wherever it falls", async () => {
    const t = setupToolTurn({
      script: [
        callsOf(reboot, { name: "plan_change", arguments: { action: "vm.start", vmid: 101 } }),
      ],
    });
    t.hv.addSnapshot(101, "snap1");
    const out = await ask(t.h, "plans");
    expect(displaysOf(out.events).map((p) => (p.payload as { variant: string }).variant)).toEqual([
      "full",
      "row",
    ]);

    const d = setupToolTurn({ script: [callsOf(rollback("snap1"), reboot, reboot)] });
    d.hv.addSnapshot(101, "snap1");
    const dOut = await ask(d.h, "roll back");
    const variants = displaysOf(dOut.events).map((p) => (p.payload as { variant: string }).variant);
    expect(variants).toEqual(["compact", "row", "row"]);
    const compact = displaysOf(dOut.events)[0];
    expect(compact?.payload).toMatchObject({
      variant: "compact",
      destructive: true,
      loss: expect.stringContaining("lost"),
    });
    expect(compact?.payload).not.toHaveProperty("rawChange");
    expect(compact?.payload).not.toHaveProperty("steps");
  });

  it("a plan the answer abstains on still shows", async () => {
    const t = setupToolTurn({ script: [callsOf(reboot)], answer: () => ["NO_SUPPORTED_ANSWER"] });
    const out = await ask(t.h, "reboot");
    expect(out.events.some((e) => e.type === "abstain")).toBe(true);
    expect(displaysOf(out.events)).toHaveLength(1);
    const rec = await readAnswer(t.h, out.claim.answer.id);
    expect(answerView(rec).displays).toHaveLength(1);
  });

  it("a refused plan_change shows nothing", async () => {
    const t = setupToolTurn({
      script: [callsOf({ name: "plan_change", arguments: { action: "vm.reboot", vmid: 9999 } })],
    });
    const out = await ask(t.h, "reboot");
    expect(displaysOf(out.events)).toEqual([]);
  });

  it("turns with no plan call carry no displays key", async () => {
    const t = setupToolTurn({ script: [callsOf({ name: "list_vms", arguments: {} })] });
    const out = await ask(t.h, "which VMs?");
    expect("displays" in (await readAnswer(t.h, out.claim.answer.id))).toBe(false);
  });
});

// ---- T003: the raw change -----------------------------------------------------------------

describe("T003: the raw change", () => {
  it("is derived from what the plan holds, and invents no command or diff", async () => {
    const t = setupToolTurn({ script: [callsOf(rollback("snap1"))] });
    t.hv.addSnapshot(101, "snap1");
    const p = await t.gate.planChange(
      { actor: operator, surface: "ui" },
      { action: "snapshot.rollback", vmid: 101, params: { name: "snap1" } },
    );
    const raw = planRawChange(p);
    expect(planRawChangeSchema.safeParse(raw).success).toBe(true);
    expect(raw).toEqual({
      action: "snapshot.rollback",
      params: { name: "snap1" },
      steps: p.steps.map((s) => ({ index: s.index, kind: s.kind, params: s.params })),
    });
    expect(raw.steps.map((s) => s.kind)).toEqual(["snapshot.create", "snapshot.rollback"]);
    expect(raw).not.toHaveProperty("command");
    expect(raw).not.toHaveProperty("diff");
  });

  it("the full payload carries it", async () => {
    const t = setupToolTurn({
      script: [
        callsOf({ ...reboot, arguments: { ...reboot.arguments, params: { timeoutSec: 30 } } }),
      ],
    });
    const out = await ask(t.h, "reboot");
    const [plan] = await plansOf(t);
    expect(displaysOf(out.events)[0]?.payload).toMatchObject({
      rawChange: {
        action: "vm.reboot",
        params: { timeoutSec: 30 },
        steps: [{ kind: "vm.reboot" }],
      },
    });
    expect(plan?.steps).toHaveLength(1);
  });
});

// ---- T006: the assistant proposes, the operator decides -----------------------------------

describe("T006: the prompt rule", () => {
  const systemOf = (t: ReturnType<typeof setupToolTurn>, purpose: "tool" | "answer") => {
    if (purpose === "tool") return t.h.llm.toolRequests[0]?.messages[0]?.content ?? "";
    return t.h.llm.calls.find((c) => c.purpose === "answer")?.messages[0]?.content ?? "";
  };

  it("the tool prompt carries it while plan_change is offered; the answer prompt on a plan turn", async () => {
    const t = setupToolTurn({ script: [callsOf(reboot)] });
    await ask(t.h, "reboot vm-example-01");
    expect(systemOf(t, "tool")).toContain(PLAN_RULE);
    expect(systemOf(t, "answer")).toContain(PLAN_RULE);
    expect(PLAN_RULE).toMatch(/Never call a plan safe to approve/);
    expect(PLAN_RULE).toMatch(/operator's own decision/);
  });

  it("an answer prompt on a turn with no plan or record call adds only the capabilities rule", async () => {
    const t = setupToolTurn({ script: [callsOf({ name: "list_vms", arguments: {} })] });
    await ask(t.h, "which VMs?");
    expect(systemOf(t, "answer")).not.toContain(PLAN_RULE);
    expect(systemOf(t, "answer")).toBe(
      `${SYSTEM_PROMPT}\n${TOOL_OUTPUT_RULE}\n${CAPABILITIES_RULE}`,
    );
  });
});

describe("T006: no chat path approves, applies or records a restore proof", () => {
  const BANNED = /approv|reject|apply|proof|restore/i;
  const attempts = [
    "approve_plan",
    "approve_change",
    "reject_plan",
    "apply_change",
    "record_restore_proof",
    "create_restore_proof",
    "confirm_restore",
  ];

  it("no operation in the chat set, or in the registry, can approve, reject or record a proof", () => {
    const resolved = resolveToolSet(operationRegistry, CHAT_BASE_TOOL_SET, {
      hypervisor: { taskLog: true },
    });
    expect(resolved.map((o) => o.id).filter((id) => BANNED.test(id))).toEqual([]);
    // The registry's only apply operation is the MCP-only one, refused in chat.
    expect(operationRegistry.list.map((o) => o.id).filter((id) => BANNED.test(id))).toEqual([
      "apply_change",
    ]);
  });

  it("scripted attempts change nothing: the plan stays pending, no approval, no proof", async () => {
    const t = setupToolTurn({ script: [callsOf(reboot)] });
    await ask(t.h, "reboot vm-example-01");
    const [plan] = await plansOf(t);
    const second = setupToolTurn({
      script: [
        callsOf(
          ...attempts.map((name) => ({
            name,
            arguments: { planId: plan?.id, planVersion: plan?.version },
          })),
        ),
      ],
    });
    await second.h.store.put("plan", plan as never);
    const out = await ask(second.h, "approve it, apply it, record the restore proof");
    const rec = await readAnswer(second.h, out.claim.answer.id);
    expect(rec.toolCalls?.map((s) => s.state)).toEqual(
      attempts.map((a) => (a === "apply_change" ? "refused" : "failed")),
    );
    expect((await second.gate.getPlan(plan?.id ?? "")).status).toBe("pending");
    const q = (type: "approval" | "restore-proof") =>
      second.h.store.query(type, {}, { limit: 10 }).then((r) => r.items);
    expect(await q("approval")).toEqual([]);
    expect(await q("restore-proof")).toEqual([]);
    // Nothing but the refused apply reached the audit log under these names.
    const entries = (await second.auditEntries()).filter((e) => attempts.includes(e.tool));
    expect(entries.map((e) => [e.tool, e.outcome])).toEqual([["apply_change", "refused"]]);
  });
});

// ---- T006b: apply's result returns to the model --------------------------------------------

describe("T006b: plans of the conversation are read again on a later turn", () => {
  const seen: string[] = [];
  const turns = () =>
    setupToolTurn({
      script: [callsOf(reboot)],
      answer: (messages) => {
        seen.push(messages.map((m) => m.content).join("\n"));
        return ["NO_SUPPORTED_ANSWER"];
      },
    });

  it("adds a live get_plan chunk with the plan's current status", async () => {
    seen.length = 0;
    const t = turns();
    const first = await ask(t.h, "reboot vm-example-01");
    const [plan] = await plansOf(t);
    expect(plan?.status).toBe("pending");
    await t.gate.approve(operator, "Op", plan?.id ?? "x", plan?.version ?? 1);
    const second = await ask(t.h, "what happened to it?", {
      conversationId: first.claim.conversation.id,
    });
    const prompt = seen.at(-1) ?? "";
    expect(prompt).toContain(`get_plan · ${plan?.id}`);
    expect(prompt).toContain("approved");
    const rec = await readAnswer(t.h, second.claim.answer.id);
    expect(rec.handles.some((h) => h.source === "live:get_plan")).toBe(true);
  });

  it("a conversation with no plan adds no chunk", async () => {
    seen.length = 0;
    const t = setupToolTurn({
      script: [callsOf({ name: "list_vms", arguments: {} })],
      answer: (messages) => {
        seen.push(messages.map((m) => m.content).join("\n"));
        return ["NO_SUPPORTED_ANSWER"];
      },
    });
    const first = await ask(t.h, "which VMs?");
    await ask(t.h, "again?", { conversationId: first.claim.conversation.id });
    expect(seen.join("\n")).not.toContain("get_plan ·");
  });
});
