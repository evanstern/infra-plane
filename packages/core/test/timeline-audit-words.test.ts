// Spec 099 T001, T002: audit summaries name the action and its main parameter, and events carry
// redacted `params` for text search. Plan records come from the store; a fixed clock throughout.
import { TIMELINE_SUMMARY_MAX } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { type AuditInput, createAuditService } from "../src/app/audit-service.js";
import { createAuditEventSource } from "../src/app/timeline-audit.js";
import type { Actor } from "../src/domain/audit.js";
import type { PlanRecord } from "../src/domain/plan.js";
import { createMiniStore } from "./support/mini-store.js";

const t0 = Date.parse("2026-12-10T10:00:00.000Z");
const operator: Actor = {
  kind: "operator",
  subject: "sub-example",
  issuer: "idp.example.internal",
};
const target = { adapter: "stub", node: "node-a", vmid: 101, name: "demo-web" };

const setup = () => {
  const store = createMiniStore();
  let now = t0;
  const audit = createAuditService(store, () => new Date(now));
  const add = (input: Partial<AuditInput> & Pick<AuditInput, "tool">, minute: number) => {
    now = t0 + minute * 60_000;
    return audit.record({
      actor: operator,
      surface: "ui",
      outcome: "succeeded",
      kind: "change",
      ...input,
    });
  };
  const seedPlan = (id: string, action: string, params: Record<string, unknown>, steps = []) =>
    store.seed("plan", {
      id,
      version: 1,
      createdAt: new Date(t0),
      action,
      target: { kind: "vm", ...target },
      vmid: 101,
      params,
      steps,
    } as unknown as PlanRecord);
  const list = async () => (await createAuditEventSource(store).list({ limit: 50 })).events;
  return { add, seedPlan, list };
};

describe("audit summaries name the action and its parameter (spec 099 D1)", () => {
  it("words a snapshot through proposal, approval and applied change, with the name not the id", async () => {
    const { add, seedPlan, list } = setup();
    seedPlan("plan-s", "snapshot.create", { name: "pre-upgrade", token: "s3cret" });
    await add(
      {
        tool: "plan_change",
        target: { vmid: 101 },
        args: { action: "snapshot.create", vmid: 101, params: { name: "pre-upgrade" } },
        planId: "plan-s",
      },
      1,
    );
    await add({ tool: "approve", target, planId: "plan-s", args: { planVersion: 1 } }, 2);
    await add({ tool: "apply_change.outcome", target, planId: "plan-s" }, 3);
    const [applied, approved, proposed] = await list();
    expect(proposed?.summary).toBe('Proposed snapshot "pre-upgrade" of demo-web');
    expect(approved?.summary).toBe('Approved snapshot "pre-upgrade" of demo-web');
    expect(applied?.summary).toBe('Applied snapshot "pre-upgrade" on demo-web: ok');
    // D2: parameters, redacted as audit args are.
    expect(proposed?.params).toEqual({
      action: "snapshot.create",
      name: "pre-upgrade",
      token: "[redacted]",
    });
    expect(applied?.params?.name).toBe("pre-upgrade");
  });

  it("uses the plan's step for a host patch count", async () => {
    const { add, seedPlan, list } = setup();
    seedPlan("plan-p", "host.patch", { scope: "security" }, [
      { index: 0, kind: "host.patch", params: { count: 3 } },
    ] as never);
    await add({ tool: "approve", target, planId: "plan-p" }, 1);
    expect((await list())[0]?.summary).toBe("Approved patch (3 security updates) of demo-web");
  });

  it("falls back to the old wording when the plan is gone and the entry names no action", async () => {
    const { add, list } = setup();
    await add({ tool: "approve", target, planId: "plan-gone" }, 1);
    await add({ tool: "apply_change.outcome", target, planId: "plan-gone" }, 2);
    const [applied, approved] = await list();
    expect(approved?.summary).toBe("Approved plan for demo-web");
    expect(applied?.summary).toBe("Applied change on demo-web: ok");
  });

  it("keeps a long parameter inside the summary limit", async () => {
    const { add, seedPlan, list } = setup();
    seedPlan("plan-l", "snapshot.delete", {
      names: ["a".repeat(300), "b".repeat(300), "c", "d"],
    });
    await add({ tool: "approve", target, planId: "plan-l" }, 1);
    const e = (await list())[0];
    expect(e?.summary.length).toBeLessThanOrEqual(TIMELINE_SUMMARY_MAX);
  });

  it("carries the arguments of an operation as params", async () => {
    const { add, list } = setup();
    await add(
      { tool: "agent_key.create", target: { agentKeyId: "k1" }, args: { name: "ci-bot" } },
      1,
    );
    expect((await list())[0]?.params).toEqual({ name: "ci-bot" });
  });
});
