// Spec 118 SC2-SC6: the run service over the in-memory store, with a stub document service and a
// registry of three test operations (a read, a record write, a plan-producing change).
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createAuditService } from "../src/app/audit-service.js";
import type { DocumentRead, DocumentService } from "../src/app/documents.js";
import { createRegistry } from "../src/app/operations/registry.js";
import { OperationRefusal, type OperationServices } from "../src/app/operations/types.js";
import { createRunbookService } from "../src/app/runbooks/service.js";
import { GateError, type PlanRecord } from "../src/domain/plan.js";
import { agent, operator } from "./support/harness.js";
import { createMiniStore } from "./support/mini-store.js";

const PLAN_ID = "urn:infra-plane:plan:00000000-0000-4000-8000-000000000001";

const text = (version: string, extra = "") =>
  [
    "# Demo runbook",
    "```infra-plane-params",
    "entity: { description: The VM }",
    "```",
    '```infra-plane tool=get_vm title="Read"',
    'vmid: "{{vmid}}"',
    "```",
    "```infra-plane tool=list_snapshots",
    'vmid: "{{vmid}}"',
    "```",
    "```infra-plane tool=plan_change title=Snapshot",
    "action: snapshot.create",
    'vmid: "{{vmid}}"',
    "params: { name: x }",
    "```",
    "```infra-plane tool=broken",
    "a: 1",
    "```",
    extra,
    `<!-- ${version} -->`,
  ].join("\n");

const setup = () => {
  const time = { now: Date.parse("2026-03-10T10:00:00Z") };
  const clock = () => new Date(time.now);
  const store = createMiniStore();
  const audit = createAuditService(store, clock);
  const doc = { version: "v1", body: text("v1"), fail: false };
  const planState: { plan: Partial<PlanRecord> | null } = {
    plan: { status: "pending", expiresAt: "2099-01-01T00:00:00Z" },
  };
  const documents: DocumentService = {
    findRunbooks: async () => ({ hits: [], skipped: [] }),
    listRunbooks: async () => ({
      hits: [
        {
          id: "docs:rb",
          title: "Demo runbook",
          source: "docs",
          locator: "runbooks/demo.md",
          snippet: null,
          rank: 1,
        },
      ],
      skipped: [],
    }),
    get: async (id) =>
      id === "docs:rb"
        ? ({
            id,
            title: "Demo runbook",
            source: "docs",
            locator: "runbooks/demo.md",
            url: null,
            version: doc.version,
            updatedAt: "2026-03-01T00:00:00Z",
            ageSeconds: 1,
            text: doc.body,
            truncated: false,
            isRunbook: true,
          } satisfies DocumentRead)
        : null,
  };
  const calls: string[] = [];
  const read = (id: string) => ({
    id,
    description: id,
    input: z.object({ vmid: z.number() }),
    effect: "read" as const,
    run: async (_c: unknown, a: { vmid: number }) => {
      calls.push(id);
      if (a.vmid === 13) throw new OperationRefusal("nope: vm 13", "not-found", "no such VM");
      return { vmid: a.vmid, token: "tok-secret-value" };
    },
  });
  const registry = createRegistry([
    read("get_vm"),
    read("list_snapshots"),
    {
      id: "plan_change",
      description: "plan",
      input: z.object({
        action: z.string(),
        vmid: z.number(),
        params: z.record(z.string(), z.unknown()).optional(),
      }),
      effect: "change" as const,
      run: async () => {
        calls.push("plan_change");
        return { id: PLAN_ID, status: "pending" };
      },
    },
  ]);
  const services = {
    audit,
    clock,
    gate: {
      getPlan: async () => {
        if (!planState.plan) throw new GateError("not-found", "gone");
        return { id: PLAN_ID, ...planState.plan } as PlanRecord;
      },
    },
  } as unknown as OperationServices;
  const svc = createRunbookService({ store, documents, registry, services: () => services, clock });
  const ctx = { actor: operator, surface: "ui" as const };
  return { svc, ctx, doc, calls, planState, time, audit, store };
};

describe("runbook service", () => {
  it("lists runbooks with their runnable step counts", async () => {
    const { svc } = setup();
    const l = await svc.list();
    expect(l.runbooks[0]).toMatchObject({
      id: "docs:rb",
      runnableSteps: 3,
      invalidSteps: 1,
      lastRun: null,
    });
  });

  it("starts a run pinned to the version, one step per cell, invalid cells skipped", async () => {
    const { svc, ctx } = setup();
    const run = await svc.start(ctx, { runbookId: "docs:rb", params: { entity: "vm:9004" } });
    expect(run.version).toBe("v1");
    expect(run.steps.map((s) => s.state)).toEqual(["pending", "pending", "pending", "skipped"]);
    expect(run.steps[0]?.input).toEqual({ vmid: 9004 });
    expect(run.steps[3]?.invalid).toBe(true);
    expect(run.nextStep).toBe(0);
  });

  it("refuses a start without the entity and for an agent", async () => {
    const { svc, ctx } = setup();
    await expect(svc.start(ctx, { runbookId: "docs:rb" })).rejects.toMatchObject({
      code: "bad-input",
    });
    await expect(
      svc.start(
        { actor: agent, surface: "mcp" },
        { runbookId: "docs:rb", params: { entity: "vm:9004" } },
      ),
    ).rejects.toMatchObject({ code: "not-operator" });
  });

  it("SC2: a read step records summary, raw result without secrets, and its audit entry", async () => {
    const { svc, ctx, audit, store } = setup();
    const run = await svc.start(ctx, { runbookId: "docs:rb", params: { entity: "vm:9004" } });
    const out = await svc.runStep(ctx, run.id, {});
    const s = out.run.steps[0];
    expect(out.preview).toBeNull();
    expect(s?.state).toBe("succeeded");
    expect(s?.summary).toBeTruthy();
    expect(s?.raw).toContain('"vmid": 9004');
    expect(s?.raw).toContain("[redacted]");
    expect(s?.raw).not.toContain("tok-secret-value");
    expect(s?.auditEntryId).toBeTruthy();
    const entries = await store.query<{ tool: string; target: Record<string, unknown> | null }>(
      "audit",
      { where: {} },
      { limit: 50 },
    );
    const tools = entries.items.map((e) => e.tool);
    expect(tools).toContain("runbook.run.started");
    const stepEntry = entries.items.find((e) => e.tool === "get_vm");
    expect(stepEntry?.target).toMatchObject({ runId: run.id, step: 0 });
    expect(audit).toBeDefined();
  });

  it("SC2: a refusal records code and message", async () => {
    const { svc, ctx } = setup();
    const run = await svc.start(ctx, { runbookId: "docs:rb", params: { entity: "vm:13" } });
    const out = await svc.runStep(ctx, run.id, {});
    expect(out.run.steps[0]).toMatchObject({
      state: "failed",
      errorCode: "not-found",
      errorMessage: "no such VM",
    });
  });

  it("SC4: steps run in order; a failed step stops the run until retried or skipped", async () => {
    const { svc, ctx } = setup();
    const run = await svc.start(ctx, { runbookId: "docs:rb", params: { entity: "vm:13" } });
    await expect(svc.runStep(ctx, run.id, { step: 1 })).rejects.toMatchObject({
      code: "precheck-failed",
    });
    await svc.runStep(ctx, run.id, {});
    await expect(svc.runStep(ctx, run.id, { step: 1 })).rejects.toMatchObject({
      code: "precheck-failed",
    });
    const retried = await svc.runStep(ctx, run.id, { step: 0 });
    expect(retried.run.steps[0]?.state).toBe("failed");
    const skipped = await svc.skipStep(ctx, run.id, 0, "the VM is gone");
    expect(skipped.steps[0]).toMatchObject({ state: "skipped", skipReason: "the VM is gone" });
    expect(skipped.nextStep).toBe(1);
  });

  it("SC3: a write previews, confirming makes the plan, and the step waits then records its final state", async () => {
    const { svc, ctx, calls, planState } = setup();
    const run = await svc.start(ctx, { runbookId: "docs:rb", params: { entity: "vm:9004" } });
    await svc.runStep(ctx, run.id, { toNextWrite: true });
    const before = calls.length;
    const prev = await svc.runStep(ctx, run.id, {});
    expect(prev.preview).toMatchObject({ operation: "plan_change", effect: "change" });
    expect(calls.length).toBe(before); // a preview ran nothing
    const made = await svc.runStep(ctx, run.id, { confirm: true });
    expect(made.run.steps[2]).toMatchObject({
      state: "waiting-plan",
      planId: PLAN_ID,
      planState: "pending",
    });
    expect(made.run.nextStep).toBeNull();
    planState.plan = { status: "approved", expiresAt: "2099-01-01T00:00:00Z" };
    expect((await svc.getRun(run.id)).steps[2]?.planState).toBe("approved");
    planState.plan = { status: "applied", outcome: "succeeded", expiresAt: "2099-01-01T00:00:00Z" };
    const done = await svc.getRun(run.id);
    expect(done.steps[2]).toMatchObject({ state: "succeeded", planState: "applied" });
    expect(done.state).toBe("finished");
    expect(done.finishedAt).not.toBeNull();
  });

  it("SC3: a rejected plan fails the step", async () => {
    const { svc, ctx, planState } = setup();
    const run = await svc.start(ctx, { runbookId: "docs:rb", params: { entity: "vm:9004" } });
    await svc.runStep(ctx, run.id, { toNextWrite: true });
    await svc.runStep(ctx, run.id, { confirm: true });
    planState.plan = { status: "rejected", expiresAt: "2099-01-01T00:00:00Z" };
    const r = await svc.getRun(run.id);
    expect(r.steps[2]).toMatchObject({ state: "failed", errorCode: "plan.rejected" });
    expect(r.state).toBe("open");
  });

  it("SC5: a run is pinned to its version and a changed document is flagged", async () => {
    const { svc, ctx, doc } = setup();
    const run = await svc.start(ctx, { runbookId: "docs:rb", params: { entity: "vm:9004" } });
    expect(run.documentChanged).toBe(false);
    doc.version = "v2";
    doc.body = text("v2", "```infra-plane tool=get_vm\nvmid: 1\n```");
    const again = await svc.getRun(run.id);
    expect(again).toMatchObject({ version: "v1", documentChanged: true, currentVersion: "v2" });
    expect(again.steps).toHaveLength(4);
    const fresh = await svc.start(ctx, { runbookId: "docs:rb", params: { entity: "vm:9004" } });
    expect(fresh.version).toBe("v2");
    expect(fresh.steps).toHaveLength(5);
  });
});
