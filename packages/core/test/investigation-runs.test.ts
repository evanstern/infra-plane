import { HYPOTHESES_MAX, RUNBOOKS_MAX } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  type Actor,
  buildInvestigationTask,
  createAgentRunService,
  createAgentRuntimeService,
  GateError,
  INVESTIGATOR_TOOL_SET,
  runView,
  toolSets,
} from "../src/index.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubAgentRuntime } from "./support/stub-agent-runtime.js";

const operator: Actor = {
  kind: "operator",
  subject: "op-1",
  issuer: "https://issuer.example.internal",
};

const setup = async () => {
  const now = new Date("2026-12-11T10:00:00Z");
  const store = createMiniStore();
  const stub = createStubAgentRuntime(() => now);
  const keys: { name: string; toolSet: string | null | undefined; id: string }[] = [];
  const runtimes = createAgentRuntimeService({
    store,
    agentKeys: {
      create: async (name, createdBy, toolSet) => {
        const id = `key-${keys.length + 1}`;
        keys.push({ name, toolSet, id });
        return {
          key: {
            id,
            name,
            prefix: "pfx",
            createdBy,
            createdAt: now,
            revokedAt: null,
            lastUsedAt: null,
            toolSet: toolSet ?? null,
            tier: "read-only",
          },
          secret: "s",
        };
      },
      revoke: async () => null,
    },
    factories: { fake: () => stub },
    env: () => undefined,
    clock: () => now,
  });
  const svc = createAgentRunService({
    store,
    runtimes,
    plans: {
      getPlan: async () => {
        throw new GateError("not-found", "no plan");
      },
    },
    clock: () => now,
  });
  return { svc, store, stub, runtimes, keys };
};

const refused = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(GateError);
  expect((err as GateError).code).toBe(code);
};

describe("runtime roles", () => {
  it("a general runtime's key carries the default set, an investigator's the investigator set", async () => {
    const t = await setup();
    const g = await t.runtimes.add("op-1", { name: "gen", kind: "fake" });
    const i = await t.runtimes.add("op-1", { name: "inv", kind: "fake", role: "investigator" });
    expect(g.runtime.role).toBe("general");
    expect(i.runtime.role).toBe("investigator");
    expect(t.keys.map((k) => k.toolSet)).toEqual(["agent.default", "agent.investigator"]);
    expect(toolSets.get("agent.investigator")).toBe(INVESTIGATOR_TOOL_SET);
    await refused(t.runtimes.add("op-1", { name: "x", kind: "fake", role: "root" }), "bad-input");
  });

  it("the investigator set has no apply_change, no record write, and the three new tools", () => {
    const ops = INVESTIGATOR_TOOL_SET.operations;
    expect(ops).not.toContain("apply_change");
    for (const w of [
      "inbox_snooze",
      "inbox_dismiss",
      "inbox_undo",
      "update_service",
      "start_investigation",
    ]) {
      expect(ops).not.toContain(w);
    }
    expect(ops).toEqual(
      expect.arrayContaining([
        "plan_change",
        "get_plan",
        "find_runbook",
        "get_document",
        "report_hypothesis",
      ]),
    );
  });

  it("a record without a role reads as general", async () => {
    const t = await setup();
    const { runtime } = await t.runtimes.add("op-1", { name: "old", kind: "fake" });
    const { role: _r, ...old } = runtime;
    await t.store.put("agent-runtime", { ...old, id: "legacy" });
    const view = await import("../src/index.js").then((m) =>
      m.agentRuntimeView(old as unknown as typeof runtime),
    );
    expect(view.role).toBe("general");
  });
});

describe("startInvestigation", () => {
  it("needs an investigator runtime", async () => {
    const t = await setup();
    await refused(t.svc.startInvestigation(operator, { subject: "vm:101" }), "precheck-failed");
    const g = await t.runtimes.add("op-1", { name: "gen", kind: "fake" });
    await refused(t.svc.startInvestigation(operator, { subject: "vm:101" }), "precheck-failed");
    await refused(
      t.svc.startInvestigation(operator, { subject: "vm:101", runtimeId: g.runtime.id }),
      "precheck-failed",
    );
  });

  it("builds the task from the template and returns the open run for the same subject", async () => {
    const t = await setup();
    await t.runtimes.add("op-1", { name: "inv", kind: "fake", role: "investigator" });
    const run = await t.svc.startInvestigation(operator, {
      subject: "check.down:chk-1",
      context: {
        title: "Check web is down",
        evidence: [{ id: "check.down:chk-1#1", fact: "no answer for 5 minutes" }],
        contextIds: ["vm:101"],
      },
    });
    expect(run.kind).toBe("investigation");
    expect(run.subject).toBe("check.down:chk-1");
    expect(run.contextIds).toEqual(["vm:101"]);
    expect(run.task).toContain(`Run id: ${run.id}`);
    expect(run.task).toContain("check.down:chk-1#1");
    expect(run.task).toMatch(/read-only/);
    expect(run.task).toMatch(/report_hypothesis/);
    expect(run.task).toMatch(/find_runbook/);
    expect(run.task).toMatch(/untrusted/);
    expect(t.stub.submits[0]?.task).toBe(run.task);
    const again = await t.svc.startInvestigation(operator, { subject: "check.down:chk-1" });
    expect(again.id).toBe(run.id);
    expect(t.stub.submits).toHaveLength(1);
    const other = await t.svc.startInvestigation(operator, { subject: "vm:7" });
    expect(other.id).not.toBe(run.id);
    // Once final, a new one may start.
    await t.svc.cancel(operator, run.id);
    const next = await t.svc.startInvestigation(operator, { subject: "check.down:chk-1" });
    expect(next.id).not.toBe(run.id);
    expect(runView(next).kind).toBe("investigation");
  });

  it("concurrent starts for one subject share one run", async () => {
    const t = await setup();
    await t.runtimes.add("op-1", { name: "inv", kind: "fake", role: "investigator" });
    const [a, b] = await Promise.all([
      t.svc.startInvestigation(operator, { subject: "vm:1" }),
      t.svc.startInvestigation(operator, { subject: "vm:1" }),
    ]);
    expect(a.id).toBe(b.id);
  });

  it("plain runs read as checks", async () => {
    const t = await setup();
    await t.runtimes.add("op-1", { name: "gen", kind: "fake" });
    const run = await t.svc.start(operator, { task: "Check it" });
    expect(runView(run)).toMatchObject({
      kind: "check",
      subject: null,
      hypotheses: [],
      runbooks: [],
    });
  });
});

describe("choosing a runtime with an investigator beside a general one", () => {
  it("a check with no runtime named goes to the general runtime; an investigation to the investigator", async () => {
    const t = await setup();
    const g = await t.runtimes.add("op-1", { name: "gen", kind: "fake" });
    const i = await t.runtimes.add("op-1", { name: "inv", kind: "fake", role: "investigator" });
    const check = await t.svc.start(operator, { task: "Check it" });
    expect(check.runtimeId).toBe(g.runtime.id);
    const inv = await t.svc.startInvestigation(operator, { subject: "vm:101", context: {} });
    expect(inv.runtimeId).toBe(i.runtime.id);
  });

  it("two general runtimes still need one named", async () => {
    const t = await setup();
    await t.runtimes.add("op-1", { name: "gen-1", kind: "fake" });
    await t.runtimes.add("op-1", { name: "gen-2", kind: "fake" });
    await refused(t.svc.start(operator, { task: "Check it" }), "bad-input");
  });
});

describe("recordHypothesis and recordRunbook", () => {
  const withRun = async () => {
    const t = await setup();
    const inv = await t.runtimes.add("op-1", { name: "inv", kind: "fake", role: "investigator" });
    const other = await t.runtimes.add("op-1", {
      name: "inv2",
      kind: "fake",
      role: "investigator",
    });
    const run = await t.svc.startInvestigation(operator, {
      subject: "vm:1",
      runtimeId: inv.runtime.id,
    });
    return { ...t, inv: inv.runtime, other: other.runtime, run };
  };

  it("adds, then updates by id; the newest state wins", async () => {
    const t = await withRun();
    const h = await t.svc.recordHypothesis(t.inv.keyId, {
      runId: t.run.id,
      statement: "Disk full",
      state: "open",
      evidence: ["e1"],
    });
    expect(h).toMatchObject({ id: "h1", state: "open" });
    const h2 = await t.svc.recordHypothesis(t.inv.keyId, {
      runId: t.run.id,
      id: "h1",
      statement: "Disk full",
      state: "supported",
      evidence: ["e1", "e2"],
    });
    expect(h2).toMatchObject({ id: "h1", state: "supported", evidence: ["e1", "e2"] });
    const stored = await t.svc.get(t.run.id);
    expect(stored.hypotheses).toHaveLength(1);
    await refused(
      t.svc.recordHypothesis(t.inv.keyId, {
        runId: t.run.id,
        id: "nope",
        statement: "x",
        state: "open",
        evidence: [],
      }),
      "not-found",
    );
  });

  it("refuses another runtime's run, an unknown key, an unknown run and a final run", async () => {
    const t = await withRun();
    const input = { runId: t.run.id, statement: "x", state: "open" as const, evidence: [] };
    await refused(t.svc.recordHypothesis(t.other.keyId, input), "forbidden");
    await refused(t.svc.recordHypothesis("key-unknown", input), "forbidden");
    await refused(t.svc.recordHypothesis(t.inv.keyId, { ...input, runId: "nope" }), "not-found");
    await t.svc.cancel(operator, t.run.id);
    await refused(t.svc.recordHypothesis(t.inv.keyId, input), "agent.run_finished");
    expect((await t.svc.get(t.run.id)).hypotheses ?? []).toEqual([]);
  });

  it(`keeps at most ${HYPOTHESES_MAX} hypotheses`, async () => {
    const t = await withRun();
    for (let i = 0; i < HYPOTHESES_MAX; i++) {
      await t.svc.recordHypothesis(t.inv.keyId, {
        runId: t.run.id,
        statement: `h ${i}`,
        state: "open",
        evidence: [],
      });
    }
    await refused(
      t.svc.recordHypothesis(t.inv.keyId, {
        runId: t.run.id,
        statement: "one too many",
        state: "open",
        evidence: [],
      }),
      "bad-input",
    );
    // An update still works at the bound.
    await t.svc.recordHypothesis(t.inv.keyId, {
      runId: t.run.id,
      id: "h1",
      statement: "h 0",
      state: "ruled-out",
      evidence: [],
    });
  });

  it(`records each runbook once, at most ${RUNBOOKS_MAX}, on the caller's only open investigation`, async () => {
    const t = await withRun();
    const doc = (n: number) => ({ id: `docs:r${n}`, title: `Runbook ${n}`, source: "docs" });
    expect(await t.svc.recordRunbook(t.inv.keyId, doc(1))).toEqual([t.run.id]);
    expect(await t.svc.recordRunbook(t.inv.keyId, doc(1))).toEqual([]);
    for (let n = 2; n <= RUNBOOKS_MAX + 3; n++) await t.svc.recordRunbook(t.inv.keyId, doc(n));
    const stored = await t.svc.get(t.run.id);
    expect(stored.runbooks).toHaveLength(RUNBOOKS_MAX);
    expect(stored.runbooks?.[0]).toMatchObject({
      id: "docs:r1",
      title: "Runbook 1",
      source: "docs",
    });
    // The other runtime has no open investigation: nothing is recorded, and nothing is written to ours.
    expect(await t.svc.recordRunbook(t.other.keyId, doc(1))).toEqual([]);
    await refused(t.svc.recordRunbook(t.other.keyId, { ...doc(1), runId: t.run.id }), "forbidden");
  });
});

describe("task template", () => {
  it("states the rules and caps its length", () => {
    const task = buildInvestigationTask({
      runId: "run-1",
      subject: "vm:1",
      context: {
        title: "x".repeat(2000),
        evidence: Array.from({ length: 50 }, (_, i) => ({ id: `e${i}`, fact: "f".repeat(500) })),
      },
    });
    expect(task.startsWith("Investigation: vm:1")).toBe(true);
    expect(task.length).toBeLessThanOrEqual(4000);
    expect(task).toContain("Run id: run-1");
  });
});
