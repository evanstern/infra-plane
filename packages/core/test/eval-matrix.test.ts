// Spec 176 T005: a model comparison over one set. One run per chosen model for one role, the other
// roles fixed, one at a time and cancellable; the runs are ordinary eval-run records tagged with a
// matrixId; the role's setting is never written, and the override reaches no other caller.
import type { GoldenSet, ModelProviderFields } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createEvalMatrixService } from "../src/app/evals/matrix.js";
import { createEvalService } from "../src/app/evals/service.js";
import { createModelService, type ModelsBaseline } from "../src/app/models/service.js";
import type { LlmProviderPort } from "../src/ports/llm-provider.js";
import { loadJudgeCases } from "./support/judge-cases.js";
import { createMiniStore } from "./support/mini-store.js";
import { agent, makeQa, operator } from "./support/qa-harness.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const prov = (url: string): ModelProviderFields => ({
  adapter: "openai-compatible",
  url,
  toolCalling: "off",
});
const baseline = (): ModelsBaseline => ({
  providers: { local: prov("http://127.0.0.1:11434/v1"), lan: prov("http://10.0.0.9:8000/v1") },
  roles: {
    answer: { provider: "local", model: "m-a" },
    judge: { provider: "local", model: "j-a" },
  },
  localOnly: false,
  fromFile: true,
});

const backups = {
  id: "backups",
  question: "when do backups run nightly",
  expect: "answer" as const,
  mustCite: ["runbook"],
  mustContain: ["02:00"],
  mustNotContain: [],
  tags: [],
};
const set: GoldenSet = { schema: 1, name: "site", cases: [backups] };

interface Seen {
  readonly purpose: string;
  readonly model: string | undefined;
}

const setup = (
  opts: {
    hold?: () => Promise<void>;
    /** The judge's reply for a calibration case, by claim. */
    judge?: (claim: string) => string;
  } = {},
) => {
  const store = createMiniStore();
  const seen: Seen[] = [];
  const cases = loadJudgeCases();
  const adapter = (): LlmProviderPort => ({
    capabilities: () => ({ streaming: true, nativeCitations: false, toolCalling: false }),
    async *stream(req) {
      seen.push({ purpose: req.purpose, model: req.model });
      if (opts.hold && req.purpose === "answer") await opts.hold();
      yield "Backups run nightly at 02:00 [S1].";
      return { stopReason: "stop" as const };
    },
    async complete(req) {
      seen.push({ purpose: req.purpose, model: req.model });
      if (req.purpose === "judge" && opts.judge) {
        const m = /Claim:\n([\s\S]*)\n\nExcerpt:/.exec(
          req.messages[req.messages.length - 1]?.content ?? "",
        );
        return opts.judge(m?.[1] ?? "");
      }
      return "SUPPORTED";
    },
    async completeWithTools() {
      return { kind: "done" as const };
    },
  });
  const models = createModelService({
    store,
    clock: () => NOW,
    baseline: baseline(),
    judgeMinAgreement: 0.9,
    judgeCases: cases,
    resolveHost: async () => ["10.0.0.9"],
    createAdapter: () => adapter(),
  });
  const h = makeQa({}, { llm: models.llm });
  const evals = createEvalService({
    store: h.store,
    qa: h.qa,
    clock: () => new Date(),
    sets: [set],
    overrides: models,
    judge: { cases, llm: models.llm },
  });
  const matrix = createEvalMatrixService({
    store: h.store,
    clock: () => new Date(),
    evals,
    models,
  });
  return { h, models, evals, matrix, seen, cases };
};

const answerModels = (seen: readonly Seen[]): (string | undefined)[] =>
  seen.filter((s) => s.purpose === "answer").map((s) => s.model);

describe("model matrix", () => {
  it("runs the set once per model for the answer role, tagged with one matrixId", async () => {
    const { models, evals, matrix, seen } = setup();
    await models.load();
    const rec = await matrix.start(operator, {
      set: "site",
      role: "answer",
      models: [
        { provider: "local", model: "m-a" },
        { provider: "lan", model: "m-b" },
      ],
    });
    expect(rec.state).toBe("running");
    await matrix.idle();
    const done = await matrix.get(rec.id);
    expect(done.state).toBe("finished");
    expect(done.configured).toEqual({ provider: "local", model: "m-a" });
    expect(done.entries.map((e) => e.runId)).toEqual([expect.any(String), expect.any(String)]);

    const runs = await Promise.all(done.entries.map((e) => evals.get(e.runId as string)));
    expect(runs.map((r) => r.matrixId)).toEqual([rec.id, rec.id]);
    expect(runs.map((r) => r.override)).toEqual([
      { role: "answer", provider: "local", model: "m-a" },
      { role: "answer", provider: "lan", model: "m-b" },
    ]);
    expect(runs.every((r) => r.state === "finished" && r.totals?.passed === 1)).toBe(true);
    // The model that answered is the one each run named, in order.
    expect(answerModels(seen)).toEqual(["m-a", "m-b"]);
    // The judge, a role the comparison left alone, kept its own model throughout.
    expect(new Set(seen.filter((s) => s.purpose === "judge").map((s) => s.model))).toEqual(
      new Set(["j-a"]),
    );

    // The view puts the runs side by side.
    const view = await matrix.view(done);
    expect(view.entries.map((e) => `${e.provider}/${e.model}:${e.run?.state}`)).toEqual([
      "local/m-a:finished",
      "lan/m-b:finished",
    ]);
    expect(view.entries.every((e) => e.run?.matrixId === rec.id)).toBe(true);
  });

  it("never writes the role setting, and the override reaches no other caller", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { models, matrix, seen, h } = setup({ hold: () => gate });
    await models.load();
    const rec = await matrix.start(operator, {
      set: "site",
      role: "answer",
      models: [
        { provider: "lan", model: "m-b" },
        { provider: "lan", model: "m-c" },
      ],
    });
    // While the first run is held on the model, an ordinary call is answered by the configured one.
    for (let i = 0; i < 100 && answerModels(seen).length === 0; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(answerModels(seen)).toEqual(["m-b"]);
    await models.llm.complete({
      purpose: "answer",
      messages: [{ role: "user", content: "hi" }],
      maxTokens: 8,
      deadline: new Date(Date.now() + 5000),
    });
    expect(seen.at(-1)).toEqual({ purpose: "answer", model: "m-a" });
    release();
    await matrix.idle();
    // The role is as it was: the same model, and no role record in the store.
    const role = (await models.list()).roles.find((r) => r.role === "answer");
    expect(role).toMatchObject({ provider: "local", model: "m-a", source: "file", version: null });
    expect((await h.store.query("model-config", {}, { limit: 10 })).items).toEqual([]);
    expect((await matrix.get(rec.id)).state).toBe("finished");
  });

  it("goes one run at a time and holds out a manual run until it is over", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { models, evals, matrix } = setup({ hold: () => gate });
    await models.load();
    const rec = await matrix.start(operator, {
      set: "site",
      role: "answer",
      models: [
        { provider: "local", model: "m-a" },
        { provider: "lan", model: "m-b" },
      ],
    });
    await expect(evals.start(operator, "site")).rejects.toMatchObject({ code: "precheck-failed" });
    await expect(
      matrix.start(operator, {
        set: "site",
        role: "answer",
        models: [
          { provider: "local", model: "m-a" },
          { provider: "lan", model: "m-b" },
        ],
      }),
    ).rejects.toMatchObject({ code: "precheck-failed" });
    release();
    await matrix.idle();
    // Once it ends, an ordinary run starts again.
    const manual = await evals.start(operator, "site");
    expect(manual.matrixId).toBeNull();
    expect(manual.override).toBeNull();
    await evals.idle();
    expect((await matrix.get(rec.id)).state).toBe("finished");
  });

  it("cancels: the run going is stopped and the rest are not started", async () => {
    const { models, evals, matrix } = setup({ hold: () => new Promise<void>(() => undefined) });
    await models.load();
    const rec = await matrix.start(operator, {
      set: "site",
      role: "answer",
      models: [
        { provider: "local", model: "m-a" },
        { provider: "lan", model: "m-b" },
      ],
    });
    for (let i = 0; i < 100; i++) {
      if ((await matrix.get(rec.id)).entries[0]?.runId) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    await expect(matrix.cancel(agent, rec.id)).rejects.toMatchObject({ code: "not-operator" });
    const closed = await matrix.cancel(operator, rec.id);
    expect(closed.state).toBe("cancelled");
    expect(closed.entries.map((e) => e.runId !== null)).toEqual([true, false]);
    expect((await evals.get(closed.entries[0]?.runId as string)).state).toBe("cancelled");
    await expect(matrix.cancel(operator, rec.id)).rejects.toMatchObject({
      code: "precheck-failed",
    });
    // The service is free again.
    expect((await evals.start(operator, "site")).state).toBe("running");
    await evals
      .cancel(operator, (await evals.list()).items[0]?.id as string)
      .catch(() => undefined);
  });

  it("a judge comparison adds the judge's TPR and TNR to each run", async () => {
    const { models, evals, matrix, cases, seen } = setup({
      // j-good agrees with every case; the other judge says "supported" to everything.
      judge: (claim) =>
        cases.find((c) => c.claim === claim)?.verdict === "unsupported"
          ? "UNSUPPORTED"
          : "SUPPORTED",
    });
    await models.load();
    const rec = await matrix.start(operator, {
      set: "site",
      role: "judge",
      models: [
        { provider: "local", model: "j-good" },
        { provider: "lan", model: "j-other" },
      ],
    });
    await matrix.idle();
    const done = await matrix.get(rec.id);
    const runs = await Promise.all(done.entries.map((e) => evals.get(e.runId as string)));
    for (const r of runs) {
      expect(r.override?.role).toBe("judge");
      expect(r.judgeCheck?.tpr.total).toBe(cases.filter((c) => c.verdict === "unsupported").length);
      expect(r.judgeCheck?.tnr.total).toBe(cases.filter((c) => c.verdict === "supported").length);
    }
    // Both judges here answer by the same rule, so both are perfect: the point is the rates exist.
    expect(runs[0]?.judgeCheck?.tpr.rate).toBe(1);
    expect(runs[0]?.judgeCheck?.tnr.rate).toBe(1);
    // Each run's judge calls, the run's own and the calibration's, went to the model it named.
    const judges = seen.filter((s) => s.purpose === "judge").map((s) => s.model);
    expect(new Set(judges)).toEqual(new Set(["j-good", "j-other"]));
    expect(judges.filter((m) => m === "j-good").length).toBeGreaterThanOrEqual(cases.length);
    // An answer-role comparison measures no judge.
    expect(
      (await evals.start(operator, "site").then(async (r) => (await evals.idle(), evals.get(r.id))))
        .judgeCheck,
    ).toBeNull();
  });

  it("refuses an agent, an unknown set and an unknown provider", async () => {
    const { models, matrix } = setup();
    await models.load();
    const ok = {
      set: "site",
      role: "answer" as const,
      models: [
        { provider: "local", model: "m-a" },
        { provider: "lan", model: "m-b" },
      ],
    };
    await expect(matrix.start(agent, ok)).rejects.toMatchObject({ code: "not-operator" });
    await expect(matrix.start(operator, { ...ok, set: "nope" })).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(
      matrix.start(operator, {
        ...ok,
        models: [
          { provider: "local", model: "m-a" },
          { provider: "ghost", model: "m-b" },
        ],
      }),
    ).rejects.toMatchObject({ code: "evals.matrix_invalid" });
    // A refusal leaves the service free.
    await expect(matrix.start(operator, ok)).resolves.toMatchObject({ state: "running" });
    await matrix.idle();
  });

  it("closes a comparison no driver owns as failed when it is read", async () => {
    const { models, h, matrix, evals } = setup();
    await models.load();
    const rec = await matrix.start(operator, {
      set: "site",
      role: "answer",
      models: [
        { provider: "local", model: "m-a" },
        { provider: "lan", model: "m-b" },
      ],
    });
    await matrix.idle();
    const fresh = createEvalMatrixService({
      store: h.store,
      clock: () => new Date(),
      evals,
      models,
    });
    const cur = await matrix.get(rec.id);
    await h.store.compareAndSet("eval-matrix", rec.id, cur.version, {
      ...cur,
      version: cur.version + 1,
      state: "running",
      finishedAt: null,
    });
    expect((await fresh.get(rec.id)).state).toBe("failed");
  });
});
