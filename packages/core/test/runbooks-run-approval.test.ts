// ADR-0131, spec 154 SC3 to SC6: one approval for a run's commands. The run service over the real
// gate and a stub host-command port. Approving records one approval on the run; each covered
// command is still its own plan, approved with via `runbook-run` and applied, with its own audit
// entries. A changed fingerprint, a tool cell, a failure, a lapse or an agent are not covered.
import { createHash } from "node:crypto";
import type { RunbookRunView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import type { DocumentRead, DocumentService } from "../src/app/documents.js";
import { createRegistry } from "../src/app/operations/registry.js";
import type { OperationServices } from "../src/app/operations/types.js";
import { createRunbookService, type RunbookRunRecord } from "../src/app/runbooks/service.js";
import { GateError } from "../src/domain/plan.js";
import type { StoredRecord } from "../src/ports/record-store.js";
import { agent, makeHarness, operator } from "./support/harness.js";
import { createStubHostCommand } from "./support/stub-host-command.js";

const fence = "```";
const BODY = [
  "# Check a host",
  `${fence}infra-plane-params`,
  "entity: { description: The VM }",
  fence,
  `${fence}infra-plane-sh host={{entity}} title="First" timeout=20`,
  "echo one",
  fence,
  `${fence}infra-plane-sh host=vm:101 title="Second"`,
  "id",
  fence,
].join("\n");

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

const setup = (over: { authzDeny?: boolean } = {}) => {
  const port = createStubHostCommand({ "vm:101": "ip-runbook" });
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
  const gate = over.authzDeny
    ? {
        ...h.gate,
        approve: async () => {
          throw new GateError("authz.denied", "you may not approve this plan");
        },
      }
    : h.gate;
  const services = { audit: h.audit, clock: h.now, gate } as unknown as OperationServices;
  const svc = createRunbookService({
    store: h.store,
    documents,
    registry: createRegistry([]),
    services: () => services,
    clock: h.now,
    hostCommands: { on: true, account: async (e: string) => port.accounts.get(e) ?? null },
  });
  const ctx = { actor: operator, surface: "ui" as const };
  const start = () => svc.start(ctx, { runbookId: "docs:rb", params: { entity: "vm:101" } });
  /** What the start shows: every command, with its hash, host and account. */
  const shown = (run: RunbookRunView) =>
    run.steps
      .filter((s) => s.command !== null)
      .map((s) => ({
        step: s.index,
        commandSha256: s.command?.commandSha256 ?? "",
        host: s.command?.host ?? "",
        account: s.command?.account ?? "",
      }));
  const approveAll = async () => {
    const run = await start();
    const approved = await svc.approveRun(ctx, run.id, shown(run));
    return { run, approved };
  };
  return { svc, ctx, port, h, start, shown, approveAll, gate };
};

describe("approving a run's commands (ADR-0131 decision 2)", () => {
  it("shows every command in full on the run, with its hash, host, account and timeout", async () => {
    const { start } = setup();
    const run = await start();
    expect(run.approval).toBeNull();
    expect(run.steps.map((s) => s.command)).toEqual([
      {
        host: "vm:101",
        account: "ip-runbook",
        timeoutSec: 20,
        text: "echo one",
        commandSha256: sha("echo one"),
      },
      {
        host: "vm:101",
        account: "ip-runbook",
        timeoutSec: 60,
        text: "id",
        commandSha256: sha("id"),
      },
    ]);
  });

  it("records who, when and each covered command's fingerprint, and one audit entry; nothing runs", async () => {
    const { approveAll, port, h } = await Promise.resolve(setup());
    const { approved } = await approveAll();
    expect(approved.approval).toMatchObject({
      state: "live",
      endedReason: null,
      by: { subject: operator.kind === "operator" ? operator.subject : "" },
      at: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-01T00:15:00.000Z",
    });
    expect(approved.approval?.covers.map((c) => c.step)).toEqual([0, 1]);
    expect(approved.approval?.covers[0]?.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(port.runs).toEqual([]);
    const entries = (await h.auditEntries()).filter((e) => e.tool === "runbook.run.approved");
    expect(entries).toHaveLength(1);
    expect(entries[0]?.args).toMatchObject({
      fingerprints: [
        { step: 0, commandSha256: sha("echo one") },
        { step: 1, commandSha256: sha("id") },
      ],
    });
  });

  it("is refused when what was shown differs from what would run", async () => {
    const { svc, ctx, start, shown } = setup();
    const run = await start();
    const bad = shown(run).map((f, i) => (i === 0 ? { ...f, commandSha256: sha("rm -rf /") } : f));
    await expect(svc.approveRun(ctx, run.id, bad)).rejects.toMatchObject({
      code: "precheck-failed",
    });
    // A command left out of the list is not approved either.
    await expect(svc.approveRun(ctx, run.id, shown(run).slice(0, 1))).rejects.toMatchObject({
      code: "precheck-failed",
    });
    expect((await svc.getRun(run.id)).approval).toBeNull();
  });

  it("an agent cannot approve a run (SC6)", async () => {
    const { svc, start, shown } = setup();
    const run = await start();
    await expect(
      svc.approveRun({ actor: agent, surface: "mcp" }, run.id, shown(run)),
    ).rejects.toMatchObject({ code: "not-operator" });
  });
});

describe("approve once, run to the end (SC3)", () => {
  it("both commands run on one request, each with its own plan, approval and apply entry", async () => {
    const { svc, ctx, port, h, approveAll } = setup();
    const { run } = await approveAll();
    const out = await svc.runStep(ctx, run.id, { toNextWrite: true, useRunApproval: true });
    await h.gate.idle();
    expect(port.runs.map((r) => r.command)).toEqual(["echo one", "id"]);
    const done = await svc.getRun(run.id);
    expect(done.state).toBe("finished");
    expect(done.steps.map((s) => s.state)).toEqual(["succeeded", "succeeded"]);
    expect(out.run.steps.map((s) => s.state)).toEqual(["succeeded", "succeeded"]);
    expect(done.steps.every((s) => s.approvedWithRun !== null)).toBe(true);
    const entries = await h.auditEntries();
    expect(entries.filter((e) => e.tool === "runbook.run.approved")).toHaveLength(1);
    const ids = done.steps.map((s) => s.planId ?? "");
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) {
      const plan = await h.gate.getPlan(id);
      const approval = await h.store.get<StoredRecord & { via?: string; runApprovalId?: string }>(
        "approval",
        plan.approvalId ?? "",
      );
      expect(approval).toMatchObject({ via: "runbook-run", runApprovalId: done.approval?.id });
      expect(plan.status).toBe("applied");
      const mine = entries.filter((e) => e.planId === id).map((e) => e.tool);
      expect(mine).toContain("runbook.command.plan");
      expect(mine).toContain("approve");
      expect(mine).toContain("apply_change");
      expect(mine).toContain("apply_change.outcome");
    }
  });

  it("without the operator's press a covered step only previews", async () => {
    const { svc, ctx, port, approveAll } = setup();
    const { run } = await approveAll();
    const out = await svc.runStep(ctx, run.id, { toNextWrite: true });
    expect(out.preview).toMatchObject({ operation: "host.command" });
    expect(port.runs).toEqual([]);
  });

  it("an agent cannot step a run, covered or not", async () => {
    const { svc, port, approveAll } = setup();
    const { run } = await approveAll();
    await expect(
      svc.runStep({ actor: agent, surface: "mcp" }, run.id, {
        toNextWrite: true,
        useRunApproval: true,
      }),
    ).rejects.toMatchObject({ code: "not-operator" });
    expect(port.runs).toEqual([]);
  });

  it("the run's own approval is not enough for another operator's plan approval at the gate", async () => {
    const { svc, ctx, h, approveAll } = setup();
    const { run } = await approveAll();
    const made = await svc.runStep(ctx, run.id, { confirm: true });
    const plan = await h.gate.getPlan(made.run.steps[0]?.planId ?? "");
    const other = { kind: "operator" as const, subject: "op-2", issuer: "https://idp.test" };
    await expect(
      h.gate.approve(other, "Other", plan.id, plan.version, {
        via: "runbook-run",
        runApproval: { runId: run.id, approvalId: run.approval?.id ?? "x" },
      }),
    ).rejects.toBeInstanceOf(GateError);
    expect((await h.gate.getPlan(plan.id)).status).toBe("pending");
  });
});

describe("a fingerprint that does not match is not covered (SC4)", () => {
  it("a changed runbook account makes the step ask as if no run approval existed", async () => {
    const { svc, ctx, port, h, approveAll } = setup();
    const { run } = await approveAll();
    port.accounts.set("vm:101", "other-account");
    const out = await svc.runStep(ctx, run.id, { toNextWrite: true, useRunApproval: true });
    expect(port.runs).toEqual([]);
    expect(out.run.steps[0]).toMatchObject({ state: "waiting-plan", planState: "pending" });
    expect(out.run.steps[0]?.approvedWithRun).toBeNull();
    const plan = await h.gate.getPlan(out.run.steps[0]?.planId ?? "");
    expect(plan.status).toBe("pending");
    expect(plan.approvalId).toBeNull();
  });

  it("changed text (the stored step no longer matches what was shown) is not covered", async () => {
    const { svc, ctx, port, h, approveAll } = setup();
    const { run } = await approveAll();
    const rec = await h.store.get<RunbookRunRecord>("runbook-run", run.id);
    if (!rec) throw new Error("no record");
    const steps = rec.steps.map((s) =>
      s.index === 0 ? { ...s, input: { ...s.input, command: "echo changed" } } : s,
    );
    await h.store.compareAndSet("runbook-run", run.id, rec.version, {
      ...rec,
      steps,
      version: rec.version + 1,
    });
    const out = await svc.runStep(ctx, run.id, { toNextWrite: true, useRunApproval: true });
    expect(port.runs).toEqual([]);
    expect(out.run.steps[0]).toMatchObject({ state: "waiting-plan", planState: "pending" });
  });

  it("the gate itself refuses a runbook-run approval of a plan the run did not cover", async () => {
    const { h, approveAll } = setup();
    const { run } = await approveAll();
    // A plan that is not a command plan of this run is never covered.
    const vm = await h.gate.planChange(
      { actor: operator, surface: "ui" },
      { action: "vm.shutdown", vmid: 101 },
    );
    await expect(
      h.gate.approve(operator, "Op", vm.id, vm.version, {
        via: "runbook-run",
        runApproval: { runId: run.id, approvalId: run.approval?.id ?? "x" },
      }),
    ).rejects.toBeInstanceOf(GateError);
    expect((await h.gate.getPlan(vm.id)).status).toBe("pending");
    await expect(
      h.gate.approve(operator, "Op", vm.id, vm.version, { via: "runbook-run" }),
    ).rejects.toBeInstanceOf(GateError);
  });

  it("an approval that lists a tool cell, or a step that is not a command, is refused", async () => {
    const { svc, ctx, start, shown } = setup();
    const run = await start();
    await expect(
      svc.approveRun(ctx, run.id, [
        ...shown(run),
        { ...(shown(run)[0] as object), step: 7 } as never,
      ]),
    ).rejects.toMatchObject({ code: "precheck-failed" });
  });
});

describe("a failure ends the approval (SC5)", () => {
  it("a covered command that exits non-zero stops the run, ends the approval and the next asks", async () => {
    const { svc, ctx, port, h, approveAll } = setup();
    port.answer = (c) => (c === "echo one" ? { exitCode: 2, stderr: "boom\n" } : {});
    const { run } = await approveAll();
    const out = await svc.runStep(ctx, run.id, { toNextWrite: true, useRunApproval: true });
    await h.gate.idle();
    expect(port.runs.map((r) => r.command)).toEqual(["echo one"]);
    const after = await svc.getRun(run.id);
    expect(after.steps.map((s) => s.state)).toEqual(["failed", "pending"]);
    expect(after.approval).toMatchObject({ state: "ended" });
    expect(after.approval?.endedReason).toMatch(/Step 1 failed/);
    expect(out.run.approval?.state).toBe("ended");
    // Continuing asks: the retry of step 1 is previewed, not run.
    const again = await svc.runStep(ctx, run.id, { toNextWrite: true, useRunApproval: true });
    expect(again.preview).toMatchObject({ operation: "host.command" });
    expect(port.runs).toHaveLength(1);
  });
});

describe("a refusal at the gate turns the step into an ordinary ask", () => {
  it("the approver's right is checked again; a denial leaves the plan pending and runs nothing", async () => {
    const { svc, ctx, port, h, approveAll } = setup({ authzDeny: true });
    const { run } = await approveAll();
    const out = await svc.runStep(ctx, run.id, { toNextWrite: true, useRunApproval: true });
    expect(port.runs).toEqual([]);
    expect(out.run.steps[0]).toMatchObject({ state: "waiting-plan", planState: "pending" });
    const plan = await h.gate.getPlan(out.run.steps[0]?.planId ?? "");
    expect(plan.status).toBe("pending");
    const refused = (await h.auditEntries()).filter(
      (e) => e.tool === "approve" && e.outcome === "refused",
    );
    expect(refused).toHaveLength(1);
  });
});

describe("a run approval lapses (SC6, decision 7)", () => {
  it("after the plan expiry window it covers nothing", async () => {
    const { svc, ctx, port, h, approveAll } = setup();
    const { run } = await approveAll();
    h.advance(16 * 60_000);
    const out = await svc.runStep(ctx, run.id, { toNextWrite: true, useRunApproval: true });
    expect(out.preview).toMatchObject({ operation: "host.command" });
    expect(port.runs).toEqual([]);
    expect((await svc.getRun(run.id)).approval?.state).toBe("lapsed");
  });

  it("with its run: a finished run's approval is lapsed", async () => {
    const { svc, ctx, h, approveAll } = setup();
    const { run } = await approveAll();
    await svc.runStep(ctx, run.id, { toNextWrite: true, useRunApproval: true });
    await h.gate.idle();
    const done = await svc.getRun(run.id);
    expect(done.state).toBe("finished");
    expect(done.approval?.state).toBe("lapsed");
  });
});
