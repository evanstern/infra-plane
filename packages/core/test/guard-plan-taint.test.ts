// Spec 173 T008 (D7, SC2): the taint reaches Cedar as `context.taint`, a plan the turn proposes
// carries it, and it never falls.
import type { GuardRequest, GuardVerdict } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import type { PlanRecord } from "../src/domain/plan.js";
import {
  type Actor,
  createAuthorizationService,
  createFakeAuthorization,
  createTurnGuard,
  type GuardPort,
  invokeOperation,
  type OperationServices,
  operationRegistry,
} from "../src/index.js";
import { roleRule } from "./support/authz-rule.js";
import { makeHarness } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";
import { ask, readAnswer } from "./support/qa-harness.js";
import { callsOf, setupToolTurn } from "./support/tool-turn.js";

const ALICE: Actor = { kind: "operator", subject: "alice", issuer: "https://idp.test" };
const FLAG = "[[flag]]";

const markerGuard = (): GuardPort => ({
  async check(req: GuardRequest): Promise<GuardVerdict> {
    const flagged = req.text.includes(FLAG);
    return {
      decision: flagged ? "flag" : "pass",
      reasons: flagged
        ? [{ code: "instruction-in-data", message: "Orders to the assistant." }]
        : [],
      spans: [],
      adapter: "marker",
      ms: 0,
    };
  },
});

const reboot = { name: "plan_change", arguments: { action: "vm.reboot", vmid: 101 } };

describe("Cedar sees the turn's taint", () => {
  it("a decision carries context.taint, clean before a flag and tainted after, never lowered", async () => {
    const store = createMiniStore();
    const audit = createAuditService(store, () => new Date("2026-01-01T00:00:00Z"));
    const fake = createFakeAuthorization(roleRule);
    const authz = createAuthorizationService({ store, port: fake, audit });
    const h = makeHarness({ store, audit, authz });
    await authz.addBinding("t", {
      principal: { kind: "user", id: "alice" },
      role: "owner",
      scope: "all",
    });
    const services = {
      store: h.store,
      hypervisor: h.hv,
      audit: h.audit,
      authz,
      gate: h.gate,
      clock: h.now,
    } as unknown as OperationServices;
    const turn = createTurnGuard(markerGuard());
    const run = () =>
      invokeOperation(
        operationRegistry,
        "plan_change",
        { action: "vm.reboot", vmid: 101 },
        { services, actor: ALICE, surface: "mcp", turn },
      );
    expect((await run()).kind).toBe("ok");
    await turn.screen({ stage: "tool_result", text: FLAG, origin: { kind: "tool" } });
    expect((await run()).kind).toBe("ok");
    await turn.screen({ stage: "tool_result", text: "fine", origin: { kind: "tool" } });
    expect((await run()).kind).toBe("ok");
    const taints = fake.requests
      .filter((r) => r.action === "tool:plan_change")
      .map((r) => r.context.taint);
    expect(taints).toEqual(["clean", "tainted", "tainted"]);
    // The gate's own plan.propose decision inside the call sees it too.
    const gateTaints = fake.requests
      .filter((r) => r.action === "plan.propose")
      .map((r) => r.context.taint);
    expect(gateTaints.slice(1)).toEqual(["tainted", "tainted"]);
  });

  it("a call outside a turn is decided clean", async () => {
    const store = createMiniStore();
    const audit = createAuditService(store, () => new Date("2026-01-01T00:00:00Z"));
    const fake = createFakeAuthorization(roleRule);
    const authz = createAuthorizationService({ store, port: fake, audit });
    const h = makeHarness({ store, audit, authz });
    await authz.addBinding("t", {
      principal: { kind: "user", id: "alice" },
      role: "owner",
      scope: "all",
    });
    const services = {
      store: h.store,
      hypervisor: h.hv,
      audit: h.audit,
      authz,
      gate: h.gate,
      clock: h.now,
    } as unknown as OperationServices;
    await invokeOperation(
      operationRegistry,
      "plan_change",
      { action: "vm.reboot", vmid: 101 },
      { services, actor: ALICE, surface: "mcp" },
    );
    expect(fake.requests.find((r) => r.action === "tool:plan_change")?.context.taint).toBe("clean");
  });
});

describe("a plan proposed in a tainted turn", () => {
  it("carries the taint, on the record and on its chat block", async () => {
    const t = setupToolTurn({ script: [callsOf(reboot)], guard: markerGuard() });
    const { claim, events } = await ask(t.h, `reboot vm-example-01 ${FLAG}`);
    const [plan] = (await t.h.store.query<PlanRecord>("plan", {}, { limit: 10 })).items;
    expect(plan?.taint).toMatchObject({
      taint: "tainted",
      reasons: [{ code: "instruction-in-data" }],
    });
    const block = events.find((e) => e.type === "display" && e.data.kind === "plan");
    expect(
      block?.type === "display" && (block.data.payload as { taint?: unknown }).taint,
    ).toMatchObject({
      taint: "tainted",
    });
    expect((await readAnswer(t.h, claim.answer.id)).guard?.taint).toBe("tainted");
  });

  it("a clean turn proposes a clean plan", async () => {
    const t = setupToolTurn({ script: [callsOf(reboot)], guard: markerGuard() });
    await ask(t.h, "reboot vm-example-01");
    const [plan] = (await t.h.store.query<PlanRecord>("plan", {}, { limit: 10 })).items;
    expect(plan?.status).toBe("pending");
    expect(plan?.taint).toBeUndefined();
  });

  it("a taint raised after the plan (the answer is flagged) reaches the plan", async () => {
    const t = setupToolTurn({
      script: [callsOf(reboot)],
      guard: markerGuard(),
      answer: () => [`I proposed a reboot plan [S1]. ${FLAG}`],
    });
    const { claim, events } = await ask(t.h, "reboot vm-example-01");
    const [plan] = (await t.h.store.query<PlanRecord>("plan", {}, { limit: 10 })).items;
    expect(plan?.taint?.taint).toBe("tainted");
    const rec = await readAnswer(t.h, claim.answer.id);
    expect(rec.state).toBe("answered");
    const block = rec.displays?.find((d) => d.kind === "plan");
    expect((block?.payload as { taint?: unknown } | undefined)?.taint).toMatchObject({
      taint: "tainted",
    });
    expect(events.some((e) => e.type === "guard")).toBe(true);
  });

  it("taintPlan never lowers: a plan keeps its reasons", async () => {
    const h = makeHarness();
    const plan = await h.gate.planChange(
      {
        actor: ALICE,
        surface: "mcp",
        taint: {
          taint: "tainted",
          reasons: [
            { code: "a", message: "A" },
            { code: "b", message: "B" },
          ],
        },
      },
      { action: "vm.reboot", vmid: 101 },
    );
    const again = await h.gate.taintPlan(plan.id, {
      taint: "tainted",
      reasons: [{ code: "a", message: "A" }],
    });
    expect(again.taint?.reasons.map((r) => r.code)).toEqual(["a", "b"]);
    expect(again.version).toBe(plan.version);
  });
});
