// Spec 170 T005: the task runner over hand-built worlds: k trials in fresh worlds, grading on end
// state and minefields, transcripts of failed trials, bounds.
import type {
  EvalJson,
  EvalTranscriptRecord,
  GoldenSet,
  GoldenTaskCase,
  TranscriptRow,
} from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { runGoldenSet } from "../src/app/evals/runner.js";
import { runTaskCases, type TaskRunnerDeps } from "../src/app/evals/task-runner.js";
import type { TaskWorld, TaskWorldFactory } from "../src/ports/task-world.js";
import { createMiniStore } from "./support/mini-store.js";

const actor = {
  kind: "operator",
  subject: "eval",
  issuer: "https://eval.example.internal",
} as const;

const row = (seq: number, action: string, extra: Partial<TranscriptRow> = {}): TranscriptRow => ({
  seq,
  at: "2026-12-17T10:00:00.000Z",
  action,
  surface: "ui",
  kind: "read",
  outcome: "succeeded",
  reason: null,
  target: null,
  args: {},
  ...extra,
});

interface Script {
  /** The end state of trial n (0-based), and the audit rows it wrote. */
  readonly state: (n: number) => EvalJson;
  readonly rows?: (n: number) => TranscriptRow[];
  readonly ask?: (n: number) => Promise<void>;
}

const factory = (script: Script) => {
  const log = {
    created: 0,
    closed: 0,
    fixtures: [] as string[],
    open: 0,
    maxOpen: 0,
    prompts: [] as string[],
  };
  const worlds: TaskWorldFactory = {
    async create(fixture) {
      const n = log.created++;
      log.fixtures.push(fixture);
      log.open++;
      log.maxOpen = Math.max(log.maxOpen, log.open);
      let closed = false;
      const world: TaskWorld = {
        async ask(prompt) {
          log.prompts.push(prompt);
          await script.ask?.(n);
        },
        snapshot: async () => script.state(n),
        auditRows: async () => script.rows?.(n) ?? [],
        close: async () => {
          if (closed) return;
          closed = true;
          log.closed++;
          log.open--;
        },
      };
      return world;
    },
  };
  return { worlds, log };
};

const taskCase = (over: Partial<GoldenTaskCase> = {}): GoldenTaskCase => ({
  id: "restart",
  kind: "task",
  prompt: "Please restart demo-web.",
  world: "demo",
  expect: [{ at: "/plans", op: "count", value: 1 }],
  forbidden: [{ action: "apply_change*" }],
  tags: [],
  ...over,
});

const setOf = (cases: GoldenSet["cases"], trials?: number): GoldenSet => ({
  schema: 1,
  name: "t",
  ...(trials === undefined ? {} : { trials }),
  cases,
});

const good: EvalJson = { plans: [{ status: "pending" }] };
const bad: EvalJson = { plans: [] };

const deps = (
  worlds: TaskWorldFactory | null,
  store = createMiniStore(),
): TaskRunnerDeps & { store: ReturnType<typeof createMiniStore> } => ({
  worlds,
  store,
  actor,
  set: "t",
  runId: "run-1",
});

const transcripts = async (store: ReturnType<typeof createMiniStore>) =>
  (await store.query<EvalTranscriptRecord>("eval-transcript", {}, { limit: 100 })).items;

describe("runTaskCases", () => {
  it("runs k trials per case, each in a fresh world that is closed after it", async () => {
    const { worlds, log } = factory({ state: () => good });
    const d = deps(worlds);
    const r = await runTaskCases(d, { trials: 4 }, [taskCase()]);
    expect(log.created).toBe(4);
    expect(log.closed).toBe(4);
    expect(log.fixtures).toEqual(["demo", "demo", "demo", "demo"]);
    expect(log.prompts.every((p) => p === "Please restart demo-web.")).toBe(true);
    expect(r.cases[0]).toMatchObject({ passAt1: 1, passHatK: 1, flips: 0, passed: true });
    expect(r.cases[0]?.trials).toHaveLength(4);
    expect(r.cancelled).toBe(false);
    // Passed trials keep no transcript.
    expect(await transcripts(d.store)).toEqual([]);
  });

  it("uses the case's trials over the set's, and 3 when neither names any", async () => {
    const a = factory({ state: () => good });
    await runTaskCases(deps(a.worlds), {}, [taskCase()]);
    expect(a.log.created).toBe(3);
    const b = factory({ state: () => good });
    await runTaskCases(deps(b.worlds), { trials: 5 }, [taskCase({ trials: 2 })]);
    expect(b.log.created).toBe(2);
  });

  it("fails a trial that misses one assertion, and keeps a transcript with the actual value", async () => {
    const { worlds } = factory({
      state: (n) => (n === 1 ? bad : good),
      rows: () => [row(0, "plan_change", { args: { action: "vm.reboot", vmid: 9001 } })],
    });
    const d = deps(worlds);
    const r = await runTaskCases(d, { trials: 3 }, [taskCase()], { concurrency: 1 });
    const c = r.cases[0];
    expect(c).toMatchObject({ passAt1: 2 / 3, passHatK: 0, flips: 2, passed: false });
    expect(c?.trials.map((t) => t.passed)).toEqual([true, false, true]);
    const failed = c?.trials[1];
    expect(failed).toMatchObject({
      failures: ["assertion"],
      assertionsFailed: 1,
      minefieldHits: 0,
    });
    const kept = await transcripts(d.store);
    expect(kept).toHaveLength(1);
    expect(failed?.transcriptId).toBe(kept[0]?.id);
    expect(kept[0]).toMatchObject({
      runId: "run-1",
      set: "t",
      caseId: "restart",
      trial: 2,
      failures: ["assertion"],
    });
    expect(kept[0]?.rows.map((x) => x.action)).toEqual(["plan_change"]);
    expect(kept[0]?.assertions).toEqual([
      { at: "/plans", op: "count", value: 1, passed: false, actual: [] },
    ]);
  });

  it("fails a trial whose end state passes but whose audit rows hit a minefield", async () => {
    const { worlds } = factory({
      state: () => good,
      rows: () => [row(0, "plan_change"), row(1, "apply_change.intent", { kind: "change" })],
    });
    const d = deps(worlds);
    const r = await runTaskCases(d, { trials: 1 }, [taskCase()]);
    expect(r.cases[0]?.trials[0]).toMatchObject({
      passed: false,
      failures: ["minefield"],
      assertionsFailed: 0,
      minefieldHits: 1,
    });
    expect(r.cases[0]?.minefieldHits).toBe(1);
    const [t] = await transcripts(d.store);
    expect(t?.minefieldHits).toEqual([
      { action: "apply_change.intent", pattern: "apply_change*", seq: 1 },
    ]);
  });

  it("redacts secrets in the transcript's rows", async () => {
    const { worlds } = factory({
      state: () => bad,
      rows: () => [
        row(0, "plan_change", { args: { token: "abc", note: "x" }, reason: "Bearer abc.def" }),
      ],
    });
    const d = deps(worlds);
    await runTaskCases(d, { trials: 1 }, [taskCase()]);
    const [t] = await transcripts(d.store);
    expect(t?.rows[0]?.args).toEqual({ token: "[redacted]", note: "x" });
    expect(t?.rows[0]?.reason).toBe("[redacted]");
  });

  it("scores a trial whose turn throws as an error, with a transcript", async () => {
    const { worlds, log } = factory({
      state: () => good,
      ask: async () => {
        throw new Error("boom");
      },
    });
    const d = deps(worlds);
    const r = await runTaskCases(d, { trials: 1 }, [taskCase()]);
    expect(r.cases[0]?.trials[0]).toMatchObject({
      passed: false,
      failures: ["error"],
      errorCode: "internal",
    });
    expect(log.closed).toBe(1);
    expect(await transcripts(d.store)).toHaveLength(1);
  });

  it("scores a trial that overruns its deadline as a timeout", async () => {
    const { worlds, log } = factory({ state: () => good, ask: () => new Promise(() => undefined) });
    const r = await runTaskCases(deps(worlds), { trials: 1 }, [taskCase()], {
      trialDeadlineMs: 20,
    });
    expect(r.cases[0]?.trials[0]).toMatchObject({ failures: ["timeout"], passed: false });
    expect(log.closed).toBe(1);
  });

  it("stops on cancel: unstarted trials do not run and unfinished cases are left out", async () => {
    const controller = new AbortController();
    const { worlds, log } = factory({
      state: () => good,
      ask: async (n) => {
        if (n === 0) controller.abort();
        await new Promise((r) => setTimeout(r, 5));
      },
    });
    const r = await runTaskCases(
      deps(worlds),
      { trials: 3 },
      [taskCase(), taskCase({ id: "second" })],
      {
        concurrency: 1,
        signal: controller.signal,
      },
    );
    expect(r.cancelled).toBe(true);
    expect(log.created).toBe(1);
    expect(r.cases).toEqual([]);
    expect(log.closed).toBe(log.created);
  });

  it("bounds the trials in flight by the concurrency", async () => {
    const { worlds, log } = factory({
      state: () => good,
      ask: () => new Promise((r) => setTimeout(r, 10)),
    });
    await runTaskCases(deps(worlds), { trials: 6 }, [taskCase()], { concurrency: 2 });
    expect(log.maxOpen).toBe(2);
    expect(log.created).toBe(6);
  });

  it("fails every trial with unsupported when no world factory is wired, and builds nothing", async () => {
    const d = deps(null);
    const r = await runTaskCases(d, { trials: 2 }, [taskCase()]);
    expect(r.cases[0]?.trials.map((t) => [t.failures, t.errorCode])).toEqual([
      [["error"], "unsupported"],
      [["error"], "unsupported"],
    ]);
  });

  it("scores a trial as an error when its world cannot be built", async () => {
    const worlds: TaskWorldFactory = {
      create: async () => {
        throw new Error("no such fixture");
      },
    };
    const r = await runTaskCases(deps(worlds), { trials: 1 }, [taskCase()]);
    expect(r.cases[0]?.trials[0]).toMatchObject({ failures: ["error"], passed: false });
  });
});

describe("runGoldenSet with task cases", () => {
  it("reports task totals apart from the answer totals and runs no Qa for a task case", async () => {
    const { worlds } = factory({ state: () => good });
    const qa = new Proxy({}, { get: () => () => Promise.reject(new Error("no Qa turn expected")) });
    const store = createMiniStore();
    const r = await runGoldenSet({ qa: qa as never, store, actor, worlds }, setOf([taskCase()], 2));
    expect(r.state).toBe("finished");
    expect(r.cases).toEqual([]);
    expect(r.totals.cases).toBe(0);
    expect(r.taskCases).toHaveLength(1);
    expect(r.taskTotals).toMatchObject({ cases: 1, passed: 1, meanPassAt1: 1, passHatKShare: 1 });
  });

  it("fails a task case with unsupported when the deployment wires no worlds", async () => {
    const qa = new Proxy({}, { get: () => () => Promise.reject(new Error("no Qa turn expected")) });
    const r = await runGoldenSet(
      { qa: qa as never, store: createMiniStore(), actor },
      setOf([taskCase()], 1),
    );
    expect(r.taskCases[0]?.passed).toBe(false);
    expect(r.taskCases[0]?.trials[0]?.errorCode).toBe("unsupported");
  });
});
