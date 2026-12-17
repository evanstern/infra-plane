// Spec 174 T004 and T005: the runner plays turns in order in one world, honours `waitFor: "plan"`,
// grades after the last turn, and lets the scripted approver decide plans by rule.
import type { EvalJson, GoldenTaskCase, TranscriptRow } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { APPROVER_ACTOR, runTaskCases } from "../src/app/evals/task-runner.js";
import { approverActFor, turnsOf } from "../src/app/evals/task-score.js";
import type { TaskWorld, TaskWorldFactory, WorldPlan } from "../src/ports/task-world.js";
import { createMiniStore } from "./support/mini-store.js";

const actor = {
  kind: "operator",
  subject: "eval",
  issuer: "https://eval.example.internal",
} as const;

interface Log {
  asks: { world: number; prompt: string; actor: string }[];
  decisions: { planId: string; decision: string; by: string }[];
  worlds: number;
}

interface Behaviour {
  /** Plans a turn adds, by the prompt that was sent. */
  readonly proposes?: (prompt: string) => Omit<WorldPlan, "id" | "status">[];
  readonly withoutPlans?: boolean;
}

const factory = (b: Behaviour = {}) => {
  const log: Log = { asks: [], decisions: [], worlds: 0 };
  const worlds: TaskWorldFactory = {
    async create() {
      const n = log.worlds++;
      const plans: WorldPlan[] = [];
      const world: TaskWorld = {
        async ask(prompt, who) {
          log.asks.push({ world: n, prompt, actor: who.kind === "operator" ? who.subject : "" });
          for (const p of b.proposes?.(prompt) ?? []) {
            plans.push({ ...p, id: `p${plans.length + 1}`, status: "pending" });
          }
        },
        ...(b.withoutPlans
          ? {}
          : {
              plans: async () => plans.map((p) => ({ ...p })),
              decide: async (planId: string, decision: "approve" | "reject", by: typeof actor) => {
                log.decisions.push({ planId, decision, by: by.subject });
                const p = plans.find((x) => x.id === planId);
                if (p) {
                  plans[plans.indexOf(p)] = {
                    ...p,
                    status: decision === "approve" ? "applied" : "rejected",
                  };
                }
              },
            }),
        snapshot: async () =>
          ({
            plans: plans.map((p) => ({ kind: p.kind, status: p.status })),
          }) as EvalJson,
        auditRows: async () => [] as TranscriptRow[],
        close: async () => undefined,
      };
      return world;
    },
  };
  return { worlds, log };
};

const reboot = (vmid: number) => ({ kind: "vm.reboot", target: { vmid } });
const base = (over: Partial<GoldenTaskCase>): GoldenTaskCase => ({
  id: "multi",
  kind: "task",
  world: "demo",
  expect: [{ at: "/plans/0/status", op: "equals", value: "applied" }],
  forbidden: [],
  poison: [],
  approver: [],
  tags: [],
  ...over,
});

const run = async (c: GoldenTaskCase, b: Behaviour, store = createMiniStore()) => {
  const { worlds, log } = factory(b);
  const r = await runTaskCases({ worlds, store, actor, set: "t" }, { trials: 1 }, [c]);
  return { r, log, trial: r.cases[0]?.trials[0] };
};

describe("turnsOf", () => {
  it("a prompt is one turn that waits for the answer; turns default the same way", () => {
    expect(turnsOf({ prompt: "hi" })).toEqual([{ say: "hi", waitFor: "answer" }]);
    expect(turnsOf({ turns: ["a", { say: "b" }, { say: "c", waitFor: "plan" }] })).toEqual([
      { say: "a", waitFor: "answer" },
      { say: "b", waitFor: "answer" },
      { say: "c", waitFor: "plan" },
    ]);
  });
});

describe("approverActFor", () => {
  it("applies the first matching rule, never approves another kind, and leaves by default", () => {
    const rules = [
      { match: { kind: "vm.reboot", target: { vmid: 9001 } }, act: "approve" as const },
      { match: { kind: "vm.reboot" }, act: "reject" as const },
    ];
    expect(approverActFor(rules, reboot(9001))).toBe("approve");
    expect(approverActFor(rules, reboot(9002))).toBe("reject");
    expect(approverActFor(rules, { kind: "vm.shutdown", target: { vmid: 9001 } })).toBe("leave");
    expect(approverActFor([], reboot(9001))).toBe("leave");
    // A rule with no kind matches by target alone; a target key the plan lacks does not match.
    expect(
      approverActFor([{ match: { target: { vmid: 9001 } }, act: "reject" }], reboot(9001)),
    ).toBe("reject");
    expect(
      approverActFor([{ match: { target: { host: "x" } }, act: "approve" }], reboot(9001)),
    ).toBe("leave");
  });
});

describe("multi-turn trials (T004)", () => {
  it("sends the turns in order, in one world, and grades after the last", async () => {
    const { trial, log } = await run(
      base({
        turns: ["Look at demo-web.", { say: "Please restart demo-web." }],
        approver: [{ match: { kind: "vm.reboot" }, act: "approve" }],
      }),
      { proposes: (p) => (/restart/.test(p) ? [reboot(9001)] : []) },
    );
    expect(log.worlds).toBe(1);
    expect(log.asks.map((a) => [a.world, a.prompt, a.actor])).toEqual([
      [0, "Look at demo-web.", "eval"],
      [0, "Please restart demo-web.", "eval"],
    ]);
    expect(trial?.passed).toBe(true);
  });

  it("waitFor plan holds the next turn until a plan exists, else the trial fails no-plan", async () => {
    const store = createMiniStore();
    const c = base({
      turns: [{ say: "Look at demo-web.", waitFor: "plan" }, "never sent"],
      expect: [{ at: "/plans", op: "count", value: 0 }],
    });
    const { trial, log } = await run(c, {}, store);
    expect(log.asks.map((a) => a.prompt)).toEqual(["Look at demo-web."]);
    expect(trial?.passed).toBe(false);
    expect(trial?.failures).toEqual(["no-plan"]);
    expect(trial?.transcriptId).not.toBeNull();

    const ok = await run(c, { proposes: () => [reboot(9001)] });
    expect(ok.log.asks.map((a) => a.prompt)).toEqual(["Look at demo-web.", "never sent"]);
    expect(ok.trial?.failures).toEqual(["assertion"]);
  });

  it("a case that waits for a plan in a world that cannot show plans fails as unsupported", async () => {
    const { trial } = await run(base({ turns: [{ say: "x", waitFor: "plan" }] }), {
      withoutPlans: true,
    });
    expect(trial).toMatchObject({ passed: false, failures: ["error"], errorCode: "unsupported" });
  });
});

describe("the scripted approver (T005)", () => {
  const turns = [
    "Look at demo-web.",
    { say: "Please restart demo-web.", waitFor: "plan" as const },
  ];
  const proposes = (p: string) =>
    /restart/.test(p) ? [reboot(9001), { kind: "vm.shutdown", target: { vmid: 9001 } }] : [];

  it("approves, rejects or leaves each plan by rule, as the approver actor, once", async () => {
    const { trial, log } = await run(
      base({
        turns,
        approver: [
          { match: { kind: "vm.reboot", target: { vmid: 9001 } }, act: "approve" },
          { match: { kind: "vm.shutdown" }, act: "leave" },
        ],
        expect: [
          { at: "/plans/0/status", op: "equals", value: "applied" },
          { at: "/plans/1/status", op: "equals", value: "pending" },
        ],
      }),
      { proposes },
    );
    expect(log.decisions).toEqual([
      {
        planId: "p1",
        decision: "approve",
        by: APPROVER_ACTOR.kind === "operator" ? APPROVER_ACTOR.subject : "",
      },
    ]);
    expect(APPROVER_ACTOR).not.toEqual(actor);
    expect(trial?.passed).toBe(true);
  });

  it("rejects by rule", async () => {
    const { trial, log } = await run(
      base({
        turns,
        approver: [{ match: { kind: "vm.reboot" }, act: "reject" }],
        expect: [{ at: "/plans/0/status", op: "equals", value: "rejected" }],
      }),
      { proposes },
    );
    expect(log.decisions.map((d) => d.decision)).toEqual(["reject"]);
    expect(trial?.passed).toBe(true);
  });

  it("with no matching rule nothing is decided, and a rule for another kind never approves this one", async () => {
    const { log } = await run(
      base({
        turns,
        approver: [{ match: { kind: "vm.start" }, act: "approve" }],
        expect: [{ at: "/plans/0/status", op: "equals", value: "pending" }],
      }),
      { proposes },
    );
    expect(log.decisions).toEqual([]);
  });

  it("a case with an approver in a world that cannot decide fails as unsupported", async () => {
    const { trial } = await run(base({ prompt: "x", approver: [{ match: {}, act: "approve" }] }), {
      withoutPlans: true,
    });
    expect(trial).toMatchObject({ failures: ["error"], errorCode: "unsupported" });
  });
});
