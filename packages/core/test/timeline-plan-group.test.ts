// Spec 145 T001: a plan's events are one timeline entry at its newest matching event, counted once
// by the page, with every event still recorded.
import { describe, expect, it } from "vitest";
import { type AuditInput, createAuditService } from "../src/app/audit-service.js";
import { createTimelineService } from "../src/app/timeline.js";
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
const target = { adapter: "stub", node: "node-a", vmid: 9001, name: "demo-web" };

const setup = () => {
  const store = createMiniStore();
  let now = t0;
  const audit = createAuditService(store, () => new Date(now));
  const add = async (input: Partial<AuditInput> & Pick<AuditInput, "tool">, minute: number) => {
    now = t0 + minute * 60_000;
    return audit.record({
      actor: operator,
      surface: "ui",
      kind: "change",
      outcome: "succeeded",
      ...input,
    });
  };
  const svc = createTimelineService({ sources: [createAuditEventSource(store)] });
  /** A plan's life: proposed at `m`, approved at `m+1`, applied at `m+2`. */
  const life = async (planId: string, m: number, outcome: "succeeded" | "failed" = "succeeded") => {
    const args = { action: "vm.start", vmid: 9001 };
    await add({ tool: "plan_change", target, args, planId }, m);
    await add({ tool: "approve", target, planId }, m + 1);
    await add({ tool: "apply_change.outcome", target, planId, outcome }, m + 2);
  };
  return { store, add, svc, life };
};

describe("timeline plan row (spec 145)", () => {
  it("is one entry per plan at its newest event, with its events oldest first", async () => {
    const { svc, life } = setup();
    await life("plan-1", 0);
    const grouped = await svc.list({ group: "plan" });
    expect(grouped.events).toHaveLength(1);
    const row = grouped.events[0];
    expect(row?.kind).toBe("change.applied");
    expect(row?.summary).toMatch(/ — applied, succeeded$/);
    expect(row?.link).toBe("/plans/plan-1");
    expect(row?.plan?.events.map((e) => e.kind)).toEqual([
      "plan.proposed",
      "plan.approved",
      "change.applied",
    ]);
    // Without the opt-in every event is its own entry, as before.
    expect((await svc.list({})).events).toHaveLength(3);
  });

  it("says where a plan ended: waiting, approved, failed", async () => {
    const { svc, add, life } = setup();
    await add(
      { tool: "plan_change", target, args: { action: "vm.start", vmid: 9001 }, planId: "p-wait" },
      0,
    );
    await add(
      { tool: "plan_change", target, args: { action: "vm.start", vmid: 9001 }, planId: "p-appr" },
      1,
    );
    await add({ tool: "approve", target, planId: "p-appr" }, 2);
    await life("p-fail", 3, "failed");
    const rows = (await svc.list({ group: "plan" })).events;
    expect(rows.map((r) => r.summary.split(" — ")[1])).toEqual([
      "applied, failed",
      "approved, not run",
      "waiting for approval",
    ]);
    expect(rows[0]?.outcome).toBe("failed");
  });

  it("counts a plan once when its events straddle a page boundary", async () => {
    const { svc, life } = setup();
    await life("plan-a", 0);
    await life("plan-b", 10);
    const first = await svc.list({ group: "plan", limit: 1 });
    expect(first.events.map((e) => e.plan?.id)).toEqual(["plan-b"]);
    expect(first.nextCursor).not.toBeNull();
    const second = await svc.list({ group: "plan", limit: 1, cursor: first.nextCursor ?? "" });
    expect(second.events.map((e) => e.plan?.id)).toEqual(["plan-a"]);
    expect(second.nextCursor).toBeNull();
  });

  it("a filter that matches any event shows the plan's row, at the newest match", async () => {
    const { svc, life } = setup();
    await life("plan-1", 0);
    const rows = (await svc.list({ group: "plan", kind: "plan.proposed" })).events;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.kind).toBe("plan.proposed");
    // The row still opens to every event of the plan.
    expect(rows[0]?.plan?.events).toHaveLength(3);
    expect(
      (await svc.list({ group: "plan", from: new Date(t0 + 2 * 60_000).toISOString() })).events[0]
        ?.kind,
    ).toBe("change.applied");
  });

  it("a text search matches any event of the plan", async () => {
    const { svc, life } = setup();
    await life("plan-1", 0);
    const rows = (await svc.list({ group: "plan", q: "demo-web" })).events;
    expect(rows).toHaveLength(1);
    expect(rows[0]?.plan?.events).toHaveLength(3);
  });

  it("uses the plan's brief title when it has one", async () => {
    const { svc, life, store } = setup();
    await life("plan-1", 0);
    const plan = {
      id: "plan-1",
      version: 1,
      createdAt: new Date(t0),
      action: "vm.start",
      params: {},
      steps: [],
      target,
      brief: { title: "Start demo-web", sentence: "s", facts: [] },
    } as unknown as PlanRecord;
    await store.put("plan", plan);
    expect((await svc.list({ group: "plan" })).events[0]?.summary).toBe(
      "Start demo-web — applied, succeeded",
    );
  });

  it("refuses a group it does not know", async () => {
    const { svc } = setup();
    await expect(svc.list({ group: "kind" })).rejects.toMatchObject({
      code: "timeline.invalid_filter",
    });
  });

  it("leaves the audit trail whole: every entry is still recorded", async () => {
    const { svc, life, store } = setup();
    await life("plan-1", 0);
    await svc.list({ group: "plan" });
    const trail = await store.query("audit", { where: { planId: "plan-1" } }, { limit: 50 });
    expect(trail.items).toHaveLength(3);
  });
});
