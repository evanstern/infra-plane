// Spec 068 T006: the eval service over the real Qa service with stub ports.
import type { GoldenSet } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createEvalService } from "../src/app/evals/service.js";
import type { Qa } from "../src/app/qa.js";
import { agent, makeQa, operator } from "./support/qa-harness.js";

const backups = {
  id: "backups",
  question: "when do backups run nightly",
  expect: "answer" as const,
  mustCite: ["runbook"],
  mustContain: ["02:00"],
  mustNotContain: [],
  tags: [],
};
const set: GoldenSet = { schema: 1, name: "site", description: "A set", cases: [backups] };
const answers = (): readonly string[] => ["Backups run nightly at 02:00 [S1]."];

const make = (qaOver?: (qa: Qa) => Qa) => {
  const h = makeQa({ answer: answers });
  const svc = createEvalService({
    store: h.store,
    qa: qaOver ? qaOver(h.qa) : h.qa,
    clock: () => new Date(),
    sets: [set],
  });
  return { h, svc };
};

describe("eval service", () => {
  it("lists the sets with case counts", () => {
    expect(make().svc.sets()).toEqual([{ name: "site", description: "A set", caseCount: 1 }]);
  });

  it("starts at once, scores in the background and stores scores without answer text", async () => {
    const { svc } = make();
    const started = await svc.start(operator, "site");
    expect(started.state).toBe("running");
    expect(started.cases).toEqual([]);
    await svc.idle();
    const done = await svc.get(started.id);
    expect(done.state).toBe("finished");
    expect(done.finishedAt).not.toBeNull();
    expect(done.totals).toMatchObject({ cases: 1, passed: 1, citationPrecision: 1 });
    expect(done.cases[0]?.conversationId).toMatch(/^urn:infra-plane:conversation:/);
    expect(JSON.stringify(done)).not.toContain("nightly");
    const page = await svc.list({ limit: 10 }, { set: "site" });
    expect(page.items.map((r) => r.id)).toEqual([started.id]);
    expect((await svc.list({ limit: 10 }, { set: "other" })).items).toEqual([]);
  });

  it("refuses agents, unknown sets and a second run while one goes", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { svc } = make((qa) => ({
      ...qa,
      run: async (c, e, o) => {
        await gate;
        return qa.run(c, e, o);
      },
    }));
    await expect(svc.start(agent, "site")).rejects.toMatchObject({ code: "not-operator" });
    await expect(svc.start(operator, "nope")).rejects.toMatchObject({ code: "not-found" });
    const first = await svc.start(operator, "site");
    await expect(svc.start(operator, "site")).rejects.toMatchObject({ code: "precheck-failed" });
    await expect(svc.cancel(agent, first.id)).rejects.toMatchObject({ code: "not-operator" });
    release();
    await svc.idle();
    await expect(svc.cancel(operator, first.id)).rejects.toMatchObject({
      code: "precheck-failed",
    });
    await expect(svc.get("missing")).rejects.toMatchObject({ code: "not-found" });
  });

  it("cancels a running run", async () => {
    const { svc } = make((qa) => ({
      ...qa,
      run: () => new Promise<never>(() => undefined),
    }));
    const r = await svc.start(operator, "site");
    const closed = await svc.cancel(operator, r.id);
    expect(closed.state).toBe("cancelled");
    expect(closed.finishedAt).not.toBeNull();
  });

  it("closes a run no task owns as failed when it is read", async () => {
    const { h, svc } = make();
    const r = await svc.start(operator, "site");
    await svc.idle();
    // A second service over the same store stands for a restart: it owns nothing.
    const fresh = createEvalService({
      store: h.store,
      qa: h.qa,
      clock: () => new Date(),
      sets: [set],
    });
    await h.store.compareAndSet("eval-run", r.id, (await svc.get(r.id)).version, {
      ...(await svc.get(r.id)),
      version: (await svc.get(r.id)).version + 1,
      state: "running",
      finishedAt: null,
    });
    expect((await fresh.get(r.id)).state).toBe("failed");
  });
});

describe("eval service with task cases (spec 170)", () => {
  const task: GoldenSet["cases"][number] = {
    id: "restart",
    kind: "task",
    prompt: "Please restart demo-web.",
    world: "demo",
    expect: [{ at: "/plans", op: "count", value: 1 }],
    forbidden: [],
    tags: [],
  };
  const mixed: GoldenSet = { schema: 1, name: "mixed", trials: 2, cases: [backups, task] };

  it("stores task scores next to answer scores, and serves a failed trial's transcript", async () => {
    const h = makeQa({ answer: answers });
    const svc = createEvalService({
      store: h.store,
      qa: h.qa,
      clock: () => new Date(),
      sets: [mixed],
      worlds: {
        create: async () => ({
          ask: async () => undefined,
          snapshot: async () => ({ plans: [] }),
          auditRows: async () => [],
          close: async () => undefined,
        }),
      },
    });
    const started = await svc.start(operator, "mixed");
    expect(started.taskCases).toEqual([]);
    await svc.idle();
    const done = await svc.get(started.id);
    expect(done.state).toBe("finished");
    expect(done.totals).toMatchObject({ cases: 1, passed: 1 });
    expect(done.taskTotals).toMatchObject({ cases: 1, passed: 0, passHatKShare: 0 });
    const score = done.taskCases[0];
    expect(score).toMatchObject({ caseId: "restart", passAt1: 0, passHatK: 0 });
    const id = score?.trials[0]?.transcriptId;
    expect(id).toMatch(/^urn:infra-plane:eval-transcript:/);
    const t = await svc.transcript(id as string);
    expect(t).toMatchObject({ runId: started.id, set: "mixed", caseId: "restart", trial: 1 });
    await expect(svc.transcript("urn:infra-plane:eval-transcript:nope")).rejects.toMatchObject({
      code: "not-found",
    });
  });
});
