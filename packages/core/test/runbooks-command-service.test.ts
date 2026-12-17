// Spec 119 SC2, SC3, SC4: the run service over the real gate and a stub host-command port. A command
// step previews first, makes a `host.command` plan on confirm and waits in `waiting-plan`; the
// approved plan runs once and the step settles from the recorded result: exit 0 succeeds, anything
// else fails and stops the run, a retry makes a new plan. With the switch off, or no runbook
// account, the step cannot run and says why.
import { describe, expect, it } from "vitest";
import type { DocumentRead, DocumentService } from "../src/app/documents.js";
import { createRegistry } from "../src/app/operations/registry.js";
import type { OperationServices } from "../src/app/operations/types.js";
import { createRunbookService } from "../src/app/runbooks/service.js";
import type { PlanRecord } from "../src/domain/plan.js";
import { agent, makeHarness, opCaller, operator } from "./support/harness.js";
import { createStubHostCommand } from "./support/stub-host-command.js";

const fence = "```";
const BODY = [
  "# Check a host",
  `${fence}infra-plane-params`,
  "entity: { description: The VM }",
  "note: { description: A note, default: hello }",
  fence,
  `${fence}infra-plane-sh host={{entity}} title="Echo" timeout=20`,
  "echo {{note}}",
  fence,
  `${fence}infra-plane-sh host=vm:101 title="Second"`,
  "id",
  fence,
].join("\n");

const setup = (over: { on?: boolean; accounts?: Record<string, string> } = {}) => {
  const port = createStubHostCommand(over.accounts ?? { "vm:101": "ip-runbook" });
  const h = makeHarness({ hostCommand: { port } });
  const documents: DocumentService = {
    findRunbooks: async () => ({ hits: [], skipped: [] }),
    listRunbooks: async () => ({ hits: [], skipped: [] }),
    get: async (id) =>
      id === "docs:rb"
        ? ({
            id,
            title: "Check a host",
            source: "docs",
            locator: "runbooks/check.md",
            url: null,
            version: "v1",
            updatedAt: "2026-03-01T00:00:00Z",
            ageSeconds: 1,
            text: BODY,
            truncated: false,
            isRunbook: true,
          } satisfies DocumentRead)
        : null,
  };
  const services = { audit: h.audit, clock: h.now, gate: h.gate } as unknown as OperationServices;
  const on = over.on ?? true;
  const svc = createRunbookService({
    store: h.store,
    documents,
    registry: createRegistry([]),
    services: () => services,
    clock: h.now,
    ...(on
      ? {
          hostCommands: {
            on: true,
            account: async (entity: string) => port.accounts.get(entity) ?? null,
          },
        }
      : {}),
  });
  const ctx = { actor: operator, surface: "ui" as const };
  const start = (params: Record<string, string> = { entity: "vm:101" }) =>
    svc.start(ctx, { runbookId: "docs:rb", params });
  const applyPlan = async (planId: string): Promise<PlanRecord> => {
    const p = await h.gate.getPlan(planId);
    const approved = await h.gate.approve(operator, "Op", p.id, p.version);
    await h.gate.applyChange(opCaller, approved.id, { waitSec: 5 });
    await h.gate.idle();
    return h.gate.getPlan(planId);
  };
  return { svc, ctx, port, h, start, applyPlan };
};

describe("starting a run with command cells", () => {
  it("resolves the host and quotes the parameter into the command, per cell", async () => {
    const { start } = setup();
    const run = await start({ entity: "vm:101", note: "it's here" });
    expect(run.steps.map((s) => [s.kind, s.state, s.effect, s.host])).toEqual([
      ["command", "pending", "change", "vm:101"],
      ["command", "pending", "change", "vm:101"],
    ]);
    expect(run.steps[0]?.input).toEqual({
      host: "vm:101",
      command: "echo 'it'\\''s here'",
      timeoutSec: 20,
    });
    expect(run.steps[0]?.tool).toBeNull();
  });

  it("a host that does not resolve to an entity key refuses the start", async () => {
    const { svc, ctx } = setup();
    await expect(
      svc.start(ctx, { runbookId: "docs:rb", params: { entity: "web-1" } }),
    ).rejects.toMatchObject({ code: "bad-input" });
  });

  it("the runbook view says whether host commands are on, and shows a command cell", async () => {
    const on = setup();
    const view = await on.svc.get("docs:rb");
    expect(view?.hostCommands).toBe("on");
    const cell = view?.segments.find((s) => s.kind === "cell");
    expect(cell).toMatchObject({
      cell: { kind: "command", host: "{{entity}}", timeoutSec: 20, effect: "change", valid: true },
    });
    expect((await setup({ on: false }).svc.get("docs:rb"))?.hostCommands).toBe("off");
  });
});

describe("running a command step (SC3)", () => {
  it("previews host, account, timeout and the exact text first, and runs nothing", async () => {
    const { svc, ctx, port, start } = setup();
    const run = await start({ entity: "vm:101", note: "x" });
    const out = await svc.runStep(ctx, run.id, {});
    expect(out.preview).toMatchObject({
      operation: "host.command",
      effect: "change",
      command: { host: "vm:101", account: "ip-runbook", timeoutSec: 20, text: "echo 'x'" },
    });
    expect(out.run.steps[0]?.state).toBe("pending");
    expect(port.runs).toEqual([]);
  });

  it("confirming makes a host.command plan, audited, and the step waits; nothing runs yet", async () => {
    const { svc, ctx, port, h, start } = setup();
    const run = await start({ entity: "vm:101", note: "x" });
    const made = await svc.runStep(ctx, run.id, { confirm: true });
    const step = made.run.steps[0];
    expect(step).toMatchObject({
      state: "waiting-plan",
      planState: "pending",
      account: "ip-runbook",
    });
    const plan = await h.gate.getPlan(step?.planId ?? "");
    expect(plan.action).toBe("host.command");
    expect(plan.params).toMatchObject({
      command: "echo 'x'",
      timeoutSec: 20,
      runId: run.id,
      stepIndex: 0,
    });
    expect(plan.target).toMatchObject({ entity: "vm:101", account: "ip-runbook", runId: run.id });
    expect(made.run.nextStep).toBeNull();
    expect(port.runs).toEqual([]);
    const tools = (await h.auditEntries()).map((e) => e.tool);
    expect(tools).toContain("runbook.command.plan");
  });

  it("an agent cannot start or step a run that holds a command", async () => {
    const { svc, start } = setup();
    const run = await start();
    await expect(
      svc.runStep({ actor: agent, surface: "mcp" }, run.id, { confirm: true }),
    ).rejects.toMatchObject({ code: "not-operator" });
  });
});

describe("two commands in one run (spec 153 SC2)", () => {
  it("each command makes its own plan, with its own approval and apply audit entry", async () => {
    const { svc, ctx, h, start, applyPlan } = setup();
    const run = await start({ entity: "vm:101", note: "x" });
    const first = await svc.runStep(ctx, run.id, { confirm: true });
    const firstId = first.run.steps[0]?.planId ?? "";
    await applyPlan(firstId);
    const second = await svc.runStep(ctx, run.id, { confirm: true });
    const secondId = second.run.steps[1]?.planId ?? "";
    await applyPlan(secondId);
    expect(firstId).not.toBe("");
    expect(secondId).not.toBe(firstId);
    const entries = await h.auditEntries();
    for (const id of [firstId, secondId]) {
      const mine = entries.filter((e) => e.planId === id).map((e) => e.tool);
      expect(mine).toContain("runbook.command.plan");
      expect(mine).toContain("apply_change.intent");
      expect(mine).toContain("apply_change.outcome");
      const plan = await h.gate.getPlan(id);
      expect(plan.approvalId).not.toBeNull();
      expect(plan.status).toBe("applied");
    }
    expect((await svc.getRun(run.id)).state).toBe("finished");
  });
});

describe("a command that was approved (SC4)", () => {
  it("runs once; exit 0 succeeds the step, records the output, and the next step can run", async () => {
    const { svc, ctx, port, start, applyPlan } = setup();
    port.answer = () => ({ stdout: "x\n", stderr: "warn\n", durationMs: 21 });
    const run = await start({ entity: "vm:101", note: "x" });
    const made = await svc.runStep(ctx, run.id, { confirm: true });
    const planId = made.run.steps[0]?.planId ?? "";
    await applyPlan(planId);
    expect(port.runs).toEqual([{ entity: "vm:101", command: "echo 'x'", timeoutMs: 20_000 }]);
    const after = await svc.getRun(run.id);
    expect(after.steps[0]).toMatchObject({
      state: "succeeded",
      exitCode: 0,
      durationMs: 21,
      stdout: "x\n",
      stderr: "warn\n",
      outputTruncated: false,
      account: "ip-runbook",
      planState: "applied",
    });
    expect(after.steps[0]?.summary).toMatch(/exit code 0/);
    expect(after.nextStep).toBe(1);
    // Reading the run again changes nothing and runs nothing more.
    await svc.getRun(run.id);
    expect(port.runs).toHaveLength(1);
  });

  it("a non-zero exit fails the step with the exit code and output, and stops the run", async () => {
    const { svc, ctx, port, start, applyPlan } = setup();
    port.answer = () => ({ exitCode: 2, stdout: "", stderr: "no such file\n" });
    const run = await start();
    const made = await svc.runStep(ctx, run.id, { confirm: true });
    await applyPlan(made.run.steps[0]?.planId ?? "");
    const after = await svc.getRun(run.id);
    expect(after.steps[0]).toMatchObject({
      state: "failed",
      exitCode: 2,
      stderr: "no such file\n",
      errorCode: "exit.2",
    });
    expect(after.state).toBe("open");
    // The next step cannot run before this one is retried or skipped.
    await expect(svc.runStep(ctx, run.id, { step: 1, confirm: true })).rejects.toMatchObject({
      code: "precheck-failed",
    });
  });

  it("a retry makes a new plan, and a second exit 0 finishes the step", async () => {
    const { svc, ctx, port, start, applyPlan } = setup();
    port.answer = () => ({ exitCode: 1 });
    const run = await start();
    const first = await svc.runStep(ctx, run.id, { confirm: true });
    const planA = first.run.steps[0]?.planId ?? "";
    await applyPlan(planA);
    expect((await svc.getRun(run.id)).steps[0]?.state).toBe("failed");
    port.answer = () => ({ exitCode: 0 });
    const again = await svc.runStep(ctx, run.id, { confirm: true });
    const planB = again.run.steps[0]?.planId ?? "";
    expect(planB).not.toBe(planA);
    expect(again.run.steps[0]).toMatchObject({
      state: "waiting-plan",
      exitCode: null,
      stdout: null,
    });
    await applyPlan(planB);
    expect((await svc.getRun(run.id)).steps[0]).toMatchObject({ state: "succeeded", exitCode: 0 });
    expect(port.runs).toHaveLength(2);
  });

  it("a rejected plan fails the step and nothing ran", async () => {
    const { svc, ctx, port, h, start } = setup();
    const run = await start();
    const made = await svc.runStep(ctx, run.id, { confirm: true });
    const p = await h.gate.getPlan(made.run.steps[0]?.planId ?? "");
    await h.gate.reject(operator, "Op", p.id, p.version);
    const after = await svc.getRun(run.id);
    expect(after.steps[0]).toMatchObject({ state: "failed", errorCode: "plan.rejected" });
    expect(port.runs).toEqual([]);
  });

  it("a host error word is recorded as the step's failure, with no exit code", async () => {
    const { svc, ctx, port, start, applyPlan } = setup();
    port.failWith = "unreachable";
    const run = await start();
    const made = await svc.runStep(ctx, run.id, { confirm: true });
    await applyPlan(made.run.steps[0]?.planId ?? "");
    expect((await svc.getRun(run.id)).steps[0]).toMatchObject({
      state: "failed",
      exitCode: null,
      errorCode: "host.unreachable",
    });
  });

  it("the whole run finishes when both command steps ran", async () => {
    const { svc, ctx, start, applyPlan } = setup();
    const run = await start();
    for (let i = 0; i < 2; i++) {
      const made = await svc.runStep(ctx, run.id, { confirm: true });
      await applyPlan(made.run.steps[i]?.planId ?? "");
    }
    const done = await svc.getRun(run.id);
    expect(done.state).toBe("finished");
    expect(done.steps.map((s) => s.state)).toEqual(["succeeded", "succeeded"]);
  });
});

describe("a command step that cannot run (SC2)", () => {
  it("with host commands off it says so, previews and runs nothing, and makes no plan", async () => {
    const { svc, ctx, start, h } = setup({ on: false });
    const run = await start();
    expect(run.steps[0]?.blocked).toMatch(/host commands are off/);
    await expect(svc.runStep(ctx, run.id, {})).rejects.toMatchObject({ code: "unsupported" });
    await expect(svc.runStep(ctx, run.id, { confirm: true })).rejects.toMatchObject({
      code: "unsupported",
    });
    const plans = await h.gate.listPlans({}, { limit: 10 });
    expect(plans.items).toEqual([]);
    expect((await svc.getRun(run.id)).steps[0]?.state).toBe("pending");
  });

  it("with no runbook account on the host it says how to set one up", async () => {
    const { svc, ctx, start } = setup();
    const run = await start({ entity: "vm:102" });
    expect(run.steps[0]?.blocked).toMatch(/no runbook account on this host/);
    expect(run.steps[0]?.blocked).toMatch(/Settings › Host access/);
    await expect(svc.runStep(ctx, run.id, {})).rejects.toMatchObject({
      code: "unsupported",
      message: expect.stringMatching(/no runbook account/),
    });
  });

  it("an account removed between the preview and the confirm is refused, not planned", async () => {
    const { svc, ctx, port, start, h } = setup();
    const run = await start();
    await svc.runStep(ctx, run.id, {});
    port.accounts.delete("vm:101");
    await expect(svc.runStep(ctx, run.id, { confirm: true })).rejects.toMatchObject({
      code: "unsupported",
    });
    expect((await h.gate.listPlans({}, { limit: 10 })).items).toEqual([]);
  });
});
