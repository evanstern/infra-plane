// Spec 068 T003: the eval runner over the real Qa service with stub ports.
import type { GoldenSet } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { type EvalRunnerDeps, runGoldenSet } from "../src/app/evals/runner.js";
import type { Qa } from "../src/app/qa.js";
import { createQaReview } from "../src/app/qa-review.js";
import type { ConversationRecord } from "../src/domain/answer.js";
import { makeQa, operator } from "./support/qa-harness.js";

const set = (...cases: GoldenSet["cases"]): GoldenSet => ({ schema: 1, name: "t", cases });
const backups = {
  id: "backups",
  question: "when do backups run nightly",
  expect: "answer" as const,
  mustCite: ["runbook"],
  mustContain: ["02:00"],
  tags: [],
};
const coffee = {
  id: "coffee",
  question: "espresso machine location",
  expect: "abstain" as const,
  mustCite: [],
  mustContain: [],
  tags: [],
};
const answers = (): readonly string[] => ["Backups run nightly at 02:00 [S1]."];

const deps = (
  h: ReturnType<typeof makeQa>,
  over: Partial<EvalRunnerDeps> = {},
): EvalRunnerDeps => ({
  qa: h.qa,
  store: h.store,
  actor: operator,
  ...over,
});

describe("runGoldenSet", () => {
  it("asks each case through the Qa service, waits for the judge and scores the record", async () => {
    const h = makeQa({ answer: answers });
    const r = await runGoldenSet(deps(h), set(backups, coffee));
    expect(r.state).toBe("finished");
    expect(r.cases.map((c) => [c.caseId, c.outcome, c.passed])).toEqual([
      ["backups", "answered", true],
      ["coffee", "abstained", true],
    ]);
    expect(r.cases[0]).toMatchObject({
      citations: { total: 1, supported: 1 },
      mustCite: { required: 1, cited: 1 },
    });
    expect(r.cases[0]?.answerId).toMatch(/^urn:infra-plane:answer:/);
    expect(r.cases[0]?.answerMs).not.toBeNull();
    expect(r.cases[0]?.judgeMs).not.toBeNull();
    expect(r.totals).toMatchObject({ cases: 2, passed: 2, citationPrecision: 1 });
    // The judge ran through the same model port as the answer.
    expect(h.llm.calls.map((c) => c.purpose)).toEqual(["answer", "judge"]);
  });

  it("tags the conversations and keeps them out of review lists, for operator and agent", async () => {
    const h = makeQa({ answer: answers });
    await runGoldenSet(deps(h), set(backups, coffee));
    const convs = await h.store.query<ConversationRecord>("conversation", {}, { limit: 10 });
    expect(convs.items).toHaveLength(2);
    expect(convs.items.every((c) => c.tag === "eval")).toBe(true);
    const review = createQaReview(h.store);
    expect((await review.listConversations(operator)).items).toEqual([]);
    expect((await review.listConversations({ kind: "agent", keyId: "key-1" })).items).toEqual([]);
    // An ordinary turn still lists, next to the eval ones.
    const claim = await h.qa.claim(operator, { question: "when do backups run nightly" });
    await (await h.qa.run(claim)).level3;
    expect((await review.listConversations(operator)).items).toHaveLength(1);
    // The eval conversation stays readable by id, for the run's links.
    const first = convs.items[0] as ConversationRecord;
    expect((await review.getConversation(operator, first.id)).turns).toHaveLength(1);
  });

  it("runs two cases at once, never more", async () => {
    const h = makeQa({ answer: answers });
    let now = 0;
    let max = 0;
    const qa: Qa = {
      ...h.qa,
      claim: h.qa.claim,
      run: async (c, emit, o) => {
        now++;
        max = Math.max(max, now);
        await new Promise((r) => setTimeout(r, 20));
        try {
          return await h.qa.run(c, emit, o);
        } finally {
          now--;
        }
      },
    };
    const cases = Array.from({ length: 6 }, (_, i) => ({ ...backups, id: `c${i}` }));
    const r = await runGoldenSet(deps(h, { qa }), set(...cases));
    expect(r.cases).toHaveLength(6);
    expect(max).toBe(2);
    // Results keep the set's order.
    expect(r.cases.map((c) => c.caseId)).toEqual(cases.map((c) => c.id));
  });

  it("scores a case that overruns its deadline as a timeout and goes on", async () => {
    const h = makeQa({ answer: answers });
    const qa: Qa = {
      ...h.qa,
      run: (c, emit, o) =>
        c.answer.question.includes("espresso")
          ? new Promise(() => undefined)
          : h.qa.run(c, emit, o),
    };
    const r = await runGoldenSet(deps(h, { qa }), set(coffee, backups), { caseDeadlineMs: 60 });
    expect(r.state).toBe("finished");
    expect(r.cases[0]).toMatchObject({
      caseId: "coffee",
      outcome: "error",
      errorCode: "unreachable",
      failures: ["timeout"],
      passed: false,
    });
    expect(r.cases[0]?.answerId).not.toBeNull();
    expect(r.cases[1]?.passed).toBe(true);
  });

  it("stops on cancel: the case in flight is cancelled, later cases never start", async () => {
    const h = makeQa({ answer: answers });
    const ctl = new AbortController();
    const started: string[] = [];
    const qa: Qa = {
      ...h.qa,
      run: (c) => {
        started.push(c.answer.question);
        return new Promise(() => undefined);
      },
    };
    const cases = [
      backups,
      { ...backups, id: "b2" },
      { ...backups, id: "b3" },
      { ...backups, id: "b4" },
    ];
    const run = runGoldenSet(deps(h, { qa }), set(...cases), { signal: ctl.signal });
    await new Promise((r) => setTimeout(r, 30));
    ctl.abort();
    const r = await run;
    expect(r.state).toBe("cancelled");
    expect(started).toHaveLength(2);
    expect(r.cases.map((c) => c.failures)).toEqual([["cancelled"], ["cancelled"]]);
    expect(r.totals.cases).toBe(2);
  });

  it("does not start anything when already cancelled", async () => {
    const h = makeQa({ answer: answers });
    const ctl = new AbortController();
    ctl.abort();
    const r = await runGoldenSet(deps(h), set(backups), { signal: ctl.signal });
    expect(r).toMatchObject({ state: "cancelled", cases: [] });
    expect(h.llm.calls).toHaveLength(0);
  });

  it("scores a refused claim with the shared code, and an unavailable model as an error", async () => {
    const h = makeQa({ answer: answers });
    const refused = await runGoldenSet(deps(h, { actor: { kind: "anonymous" } }), set(backups));
    expect(refused.cases[0]).toMatchObject({ outcome: "error", errorCode: "forbidden" });
    const down = makeQa({ failAnswer: "Unreachable" });
    const r = await runGoldenSet(deps(down), set(backups));
    expect(r.cases[0]).toMatchObject({ outcome: "error", errorCode: "model-unavailable" });
    expect(r.totals.passed).toBe(0);
  });

  it("times turns with the injected clock", async () => {
    const h = makeQa({ answer: answers });
    let t = Date.parse("2026-12-12T10:00:00Z");
    const clock = () => {
      t += 7;
      return new Date(t);
    };
    const r = await runGoldenSet(deps(h, { clock }), set(backups), { concurrency: 1 });
    expect(r.cases[0]).toMatchObject({ answerMs: 7, judgeMs: 7 });
    expect(r.startedAt < r.finishedAt).toBe(true);
  });

  it("calls the observer per case and survives it throwing", async () => {
    const h = makeQa({ answer: answers });
    const seen: string[] = [];
    const r = await runGoldenSet(deps(h), set(backups, coffee), {
      onCase: (s) => {
        seen.push(s.caseId);
        throw new Error("observer");
      },
    });
    expect(seen.sort()).toEqual(["backups", "coffee"]);
    expect(r.cases).toHaveLength(2);
  });

  it("opts in to personal sources only for a case that declares it (spec 071)", async () => {
    const h = makeQa({ answer: answers });
    const asked: (boolean | undefined)[] = [];
    const qa: Qa = {
      ...h.qa,
      claim: (actor, input) => {
        asked.push(input.personalSources);
        return h.qa.claim(actor, input);
      },
    };
    await runGoldenSet(
      deps(h, { qa }),
      set(backups, { ...coffee, id: "coffee-on", personalSources: true }, coffee),
      { concurrency: 1 },
    );
    expect(asked).toEqual([false, true, false]);
  });
});
