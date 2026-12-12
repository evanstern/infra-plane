import { describe, expect, it, vi } from "vitest";
import {
  JUDGE_MAX_TOKENS,
  JUDGE_RETRY_MAX_TOKENS,
  type JudgeUnparsedEvent,
  judgeAnswer,
} from "../src/app/qa-judge.js";
import {
  buildJudgeMessages,
  JUDGE_SHARED_SYSTEM_PROMPT,
  JUDGE_SYSTEM_PROMPT,
  parseJudgeVerdict,
} from "../src/app/qa-prompts.js";
import { ANSWER_SCHEMA_VERSION, type AnswerRecord } from "../src/domain/answer.js";
import { PortError } from "../src/ports/errors.js";
import { createMiniStore } from "./support/mini-store.js";
import { operator } from "./support/qa-harness.js";
import { createStubLlm } from "./support/stub-llm.js";

const record = (n: number): AnswerRecord => ({
  id: "urn:infra-plane:answer:01900000-0000-7000-8000-000000000009",
  version: 2,
  createdAt: new Date(),
  schema: ANSWER_SCHEMA_VERSION,
  conversationId: "urn:infra-plane:conversation:01900000-0000-7000-8000-000000000009",
  turn: 1,
  actorKey: "operator:https://idp.test|op-1",
  actor: operator,
  question: "q",
  state: "answered",
  sources: { routed: ["docs"], timedOut: [], failed: [] },
  handles: Array.from({ length: n }, (_, i) => ({
    handle: `S${i + 1}`,
    source: "docs",
    itemId: `i${i}`,
    ref: { locator: `l${i}`, version: "v1", url: null },
    updatedAt: "2026-01-01T00:00:00.000Z",
    kind: "document" as const,
    title: `t${i}`,
    chunkText: `chunk text ${i + 1}`,
    carried: false,
  })),
  sentences: Array.from({ length: n }, (_, i) => ({
    index: i,
    text: `Claim ${i + 1} [S${i + 1}].`,
    uncited: false,
    droppedMarkers: 0,
    heading: false,
    provenance: null,
    citations: [
      {
        handle: `S${i + 1}`,
        level1: "pass" as const,
        level2: "n/a" as const,
        level3: "checking" as const,
        level3Reason: null,
      },
    ],
  })),
  cutOff: false,
  budgetSkipped: [],
  retracted: false,
  abstainReason: null,
  level3: "running",
  finishedAt: null,
});

const seeded = (n: number) => {
  const store = createMiniStore();
  const rec = record(n);
  store.seed("answer", rec);
  return { store, rec };
};
const clock = () => new Date();
const reasons = (r: AnswerRecord) =>
  r.sentences.flatMap((s) => s.citations.map((c) => c.level3Reason));
const levels = (r: AnswerRecord) => r.sentences.flatMap((s) => s.citations.map((c) => c.level3));

describe("parseJudgeVerdict", () => {
  it.each([
    ["SUPPORTED", "supported"],
    ["supported", "supported"],
    [" Unsupported.\n", "unsupported"],
    ["UNSUPPORTED", "unsupported"],
    ["SUPPORTED because the excerpt says so", "supported"],
    ["unsupported.", "unsupported"],
    ["UNSUPPORTED - the excerpt is about backups", "unsupported"],
    ["**Supported**, because the excerpt says so", "supported"],
    ['"Unsupported"', "unsupported"],
    ["_supported_", "supported"],
    ["`SUPPORTED`", "supported"],
    ["It is SUPPORTED because", "not-verified"],
    ["UNSUPPORT", "not-verified"],
    ["supportedness", "not-verified"],
    ["Yes", "not-verified"],
    ["", "not-verified"],
    ["maybe", "not-verified"],
  ])("%j gives %s", (reply, want) => {
    expect(parseJudgeVerdict(reply)).toBe(want);
  });
  it("gives the judge the claim and the excerpt", () => {
    const m = buildJudgeMessages("the claim", "the excerpt");
    expect(m.at(-1)?.content).toContain("the claim");
    expect(m.at(-1)?.content).toContain("the excerpt");
  });
});

describe("parseJudgeVerdict, shared claim", () => {
  it.each([
    ["PARTIAL", "supported"],
    ["partial, it covers one VM", "supported"],
    ['{"verdict": "partial"}', "supported"],
    ["SUPPORTED", "supported"],
    ["UNSUPPORTED", "unsupported"],
    ["huh", "not-verified"],
    ["", "not-verified"],
  ])("%j gives %s", (reply, want) => {
    expect(parseJudgeVerdict(reply, { shared: true })).toBe(want);
  });
  it("keeps PARTIAL unsupported in single mode", () => {
    expect(parseJudgeVerdict("PARTIAL")).toBe("unsupported");
    expect(parseJudgeVerdict("PARTIAL", { shared: false })).toBe("unsupported");
  });
  it("picks the shared prompt only for two or more citations", () => {
    const one = buildJudgeMessages("c", "e", { citations: 1 });
    const none = buildJudgeMessages("c", "e");
    const many = buildJudgeMessages("c", "e", { citations: 3 });
    expect(one[0]?.content).toBe(JUDGE_SYSTEM_PROMPT);
    expect(none).toEqual(one);
    expect(many[0]?.content).toBe(JUDGE_SHARED_SYSTEM_PROMPT);
    expect(many.at(-1)?.content).toContain("This claim cites 3 excerpts together; you see one.");
    expect(one.at(-1)?.content).not.toContain("cites");
  });
});

/** One sentence citing `handles` of an n-handle record. */
const multi = (handles: readonly string[], n = handles.length): AnswerRecord => {
  const base = record(n);
  return {
    ...base,
    sentences: [
      {
        ...(base.sentences[0] as AnswerRecord["sentences"][number]),
        index: 0,
        text: `All the VMs are healthy ${handles.map((h) => `[${h}]`).join("")}.`,
        citations: handles.map((h) => ({
          handle: h,
          level1: "pass" as const,
          level2: "n/a" as const,
          level3: "checking" as const,
          level3Reason: null,
        })),
      },
    ],
  };
};
const seedRec = (rec: AnswerRecord) => {
  const store = createMiniStore();
  store.seed("answer", rec);
  return store;
};

describe("judgeAnswer, sentences with several citations", () => {
  it("settles the live case: one claim about six VMs citing six single-VM readings", async () => {
    const rec = multi(["S1", "S2", "S3", "S4", "S5", "S6"]);
    const store = seedRec(rec);
    // Each excerpt carries one VM; the shared judge answers PARTIAL, as the live replies would.
    const llm = createStubLlm({ judge: () => "PARTIAL" });
    const out = await judgeAnswer({ store, llm, clock, deadlineMs: 1000 }, rec);
    expect(levels(out)).toEqual(Array(6).fill("supported"));
    expect(reasons(out)).toEqual(Array(6).fill(null));
    expect(llm.calls).toHaveLength(6);
    expect(llm.calls.every((c) => c.messages[0]?.content === JUDGE_SHARED_SYSTEM_PROMPT)).toBe(
      true,
    );
    expect(llm.calls[0]?.messages.at(-1)?.content).toContain("cites 6 excerpts together");
  });

  it("supports both citations when each supports one half", async () => {
    const rec = multi(["S1", "S2"]);
    const llm = createStubLlm({ judge: () => "SUPPORTED" });
    const out = await judgeAnswer({ store: seedRec(rec), llm, clock, deadlineMs: 1000 }, rec);
    expect(levels(out)).toEqual(["supported", "supported"]);
  });

  it("still rejects an excerpt that supports no part of the claim", async () => {
    const rec = multi(["S1", "S2"]);
    const llm = createStubLlm({
      judge: (p) => (p.includes("chunk text 2") ? "UNSUPPORTED" : "PARTIAL"),
    });
    const out = await judgeAnswer({ store: seedRec(rec), llm, clock, deadlineMs: 1000 }, rec);
    expect(levels(out)).toEqual(["supported", "unsupported"]);
  });

  it("keeps PARTIAL unsupported for a single citation, with the single prompt", async () => {
    const rec = multi(["S1"]);
    const llm = createStubLlm({ judge: () => "PARTIAL" });
    const out = await judgeAnswer({ store: seedRec(rec), llm, clock, deadlineMs: 1000 }, rec);
    expect(levels(out)).toEqual(["unsupported"]);
    expect(llm.calls[0]?.messages[0]?.content).toBe(JUDGE_SYSTEM_PROMPT);
  });

  it("counts a handle cited twice once", async () => {
    const rec = multi(["S1", "S1"], 1);
    const llm = createStubLlm({ judge: () => "PARTIAL" });
    const out = await judgeAnswer({ store: seedRec(rec), llm, clock, deadlineMs: 1000 }, rec);
    expect(llm.calls[0]?.messages[0]?.content).toBe(JUDGE_SYSTEM_PROMPT);
    expect(levels(out)[0]).toBe("unsupported");
  });

  it("uses shared mode when the other citations are already settled", async () => {
    const rec = multi(["S1", "S2"]);
    const first = rec.sentences[0] as AnswerRecord["sentences"][number];
    const settled: AnswerRecord = {
      ...rec,
      sentences: [
        {
          ...first,
          citations: first.citations.map((c) =>
            c.handle === "S1"
              ? { ...c, level1: "fail" as const, level3: "not-verified" as const }
              : c,
          ),
        },
      ],
    };
    const llm = createStubLlm({ judge: () => "PARTIAL" });
    const out = await judgeAnswer(
      { store: seedRec(settled), llm, clock, deadlineMs: 1000 },
      settled,
    );
    expect(llm.calls).toHaveLength(1);
    expect(llm.calls[0]?.messages[0]?.content).toBe(JUDGE_SHARED_SYSTEM_PROMPT);
    expect(levels(out)[1]).toBe("supported");
  });
});

describe("judgeAnswer, empty replies and the unparsed hook", () => {
  it("retries an empty reply once with the larger budget", async () => {
    const { store, rec } = seeded(1);
    let n = 0;
    const llm = createStubLlm({ judge: () => (n++ === 0 ? "" : "SUPPORTED") });
    const out = await judgeAnswer({ store, llm, clock, deadlineMs: 1000 }, rec);
    expect(levels(out)).toEqual(["supported"]);
    expect(llm.calls.map((c) => c.maxTokens)).toEqual([JUDGE_MAX_TOKENS, JUDGE_RETRY_MAX_TOKENS]);
    expect(JUDGE_RETRY_MAX_TOKENS).toBe(1024);
  });

  it("uses 4 x the configured budget when that is larger than the retry budget", async () => {
    const { store, rec } = seeded(1);
    let n = 0;
    const llm = createStubLlm({ judge: () => (n++ === 0 ? "" : "SUPPORTED") });
    await judgeAnswer({ store, llm, clock, deadlineMs: 1000, maxTokens: 512 }, rec);
    expect(llm.calls.map((c) => c.maxTokens)).toEqual([512, 2048]);
  });

  it("settles not-verified/parse after two empty replies and reports them", async () => {
    const { store, rec } = seeded(1);
    const llm = createStubLlm({ judge: () => "" });
    const seen: JudgeUnparsedEvent[] = [];
    const out = await judgeAnswer(
      { store, llm, clock, deadlineMs: 1000, onUnparsed: (e) => seen.push(e) },
      rec,
    );
    expect(levels(out)).toEqual(["not-verified"]);
    expect(reasons(out)).toEqual(["parse"]);
    expect(llm.calls).toHaveLength(2);
    expect(seen).toEqual([
      { answerId: rec.id, sentenceIndex: 0, handle: "S1", empty: true, retried: true, reply: "" },
    ]);
  });

  it("does not retry a non-empty unparseable reply, and cuts the logged reply to 300 chars", async () => {
    const { store, rec } = seeded(1);
    const garbage = `maybe ${"x".repeat(500)}`;
    const llm = createStubLlm({ judge: () => garbage });
    const seen: JudgeUnparsedEvent[] = [];
    const out = await judgeAnswer(
      { store, llm, clock, deadlineMs: 1000, onUnparsed: (e) => seen.push(e) },
      rec,
    );
    expect(reasons(out)).toEqual(["parse"]);
    expect(llm.calls).toHaveLength(1);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ empty: false, retried: false });
    expect(seen[0]?.reply).toBe(garbage.slice(0, 300));
  });

  it("is not broken by a throwing onUnparsed hook", async () => {
    const { store, rec } = seeded(1);
    const llm = createStubLlm({ judge: () => "huh" });
    const out = await judgeAnswer(
      {
        store,
        llm,
        clock,
        deadlineMs: 1000,
        onUnparsed: () => {
          throw new Error("boom");
        },
      },
      rec,
    );
    expect(reasons(out)).toEqual(["parse"]);
    expect(out.level3).toBe("finished");
  });

  it("settles by the deadline rule when the deadline passes during the retry", async () => {
    const { store, rec } = seeded(1);
    let n = 0;
    const llm = createStubLlm({
      judge: () => (n++ === 0 ? "" : new Promise(() => undefined)),
    });
    const out = await judgeAnswer({ store, llm, clock, deadlineMs: 80 }, rec);
    expect(llm.calls).toHaveLength(2);
    expect(levels(out)).toEqual(["not-verified"]);
    expect(reasons(out)).toEqual(["deadline"]);
    expect(out.level3).toBe("deadline");
  });
});

describe("judgeAnswer", () => {
  it("gives each citation its own verdict, updates the record by compare-and-set", async () => {
    const { store, rec } = seeded(3);
    const llm = createStubLlm({
      judge: (p) =>
        p.includes("Claim 2") ? "UNSUPPORTED" : p.includes("Claim 3") ? "huh" : "SUPPORTED",
    });
    const events: string[] = [];
    const out = await judgeAnswer({ store, llm, clock, deadlineMs: 1000 }, rec, (v) =>
      events.push(`${v.sentenceIndex}:${v.level3}`),
    );
    expect(levels(out)).toEqual(["supported", "unsupported", "not-verified"]);
    expect(reasons(out)).toEqual([null, null, "parse"]);
    expect(out.level3).toBe("finished");
    expect(out.finishedAt).not.toBeNull();
    expect(events.sort()).toEqual(["0:supported", "1:unsupported", "2:not-verified"]);
    const stored = await store.get<AnswerRecord>("answer", rec.id);
    expect(stored).toEqual(out);
    // One write per verdict, plus the closing write.
    expect(out.version).toBe(rec.version + 4);
    expect(llm.calls.every((c) => c.purpose === "judge")).toBe(true);
    // The judge sees the cited chunk text.
    expect(llm.calls.some((c) => c.messages.at(-1)?.content.includes("chunk text 2"))).toBe(true);
  });

  it("runs at most four judge calls at once", async () => {
    const { store, rec } = seeded(10);
    const llm = createStubLlm({
      judge: async () => new Promise((r) => setTimeout(() => r("SUPPORTED"), 15)),
    });
    const out = await judgeAnswer({ store, llm, clock, deadlineMs: 2000 }, rec);
    expect(llm.judgeActive.max).toBe(4);
    expect(levels(out).every((l) => l === "supported")).toBe(true);
  });

  it("turns open citations into not-verified when the deadline passes", async () => {
    const { store, rec } = seeded(3);
    const llm = createStubLlm({
      judge: (p) => (p.includes("Claim 1") ? "SUPPORTED" : new Promise(() => undefined)),
    });
    const events: string[] = [];
    const t0 = Date.now();
    const out = await judgeAnswer({ store, llm, clock, deadlineMs: 80 }, rec, (v) =>
      events.push(v.level3),
    );
    expect(Date.now() - t0).toBeLessThan(400);
    expect(levels(out)).toEqual(["supported", "not-verified", "not-verified"]);
    expect(reasons(out)).toEqual([null, "deadline", "deadline"]);
    expect(out.level3).toBe("deadline");
    expect(events.sort()).toEqual(["not-verified", "not-verified", "supported"]);
  });

  it("leaves a chip at checking until the deadline when the judge call fails", async () => {
    vi.useFakeTimers();
    try {
      const { store, rec } = seeded(2);
      const llm = createStubLlm({
        judge: (p) => {
          if (p.includes("Claim 1")) return "SUPPORTED";
          throw new PortError("Unreachable", "down");
        },
      });
      const events: string[] = [];
      let settled = false;
      const run = judgeAnswer({ store, llm, clock, deadlineMs: 45_000 }, rec, (v) =>
        events.push(`${v.sentenceIndex}:${v.level3}`),
      ).then((r) => {
        settled = true;
        return r;
      });
      await vi.advanceTimersByTimeAsync(44_000);
      expect(settled).toBe(false);
      expect(events).toEqual(["0:supported"]);
      expect(levels((await store.get<AnswerRecord>("answer", rec.id)) as AnswerRecord)).toEqual([
        "supported",
        "checking",
      ]);
      // Not retried: one call per citation.
      expect(llm.calls).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(1_001);
      const out = await run;
      expect(levels(out)).toEqual(["supported", "not-verified"]);
      expect(reasons(out)).toEqual([null, "call-failed"]);
      expect(out.level3).toBe("deadline");
      expect(events).toEqual(["0:supported", "1:not-verified"]);
      expect(llm.calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("records deadline, not call-failed, for a call aborted by the deadline", async () => {
    const { store, rec } = seeded(2);
    // The stub rejects with Unreachable at the deadline, as a real adapter does when aborted.
    const llm = createStubLlm({
      judge: (p) => (p.includes("Claim 1") ? "SUPPORTED" : new Promise(() => undefined)),
    });
    const out = await judgeAnswer({ store, llm, clock, deadlineMs: 60 }, rec);
    expect(reasons(out)).toEqual([null, "deadline"]);
  });

  it("records missing-chunk when the chunk text was not kept", async () => {
    const { store, rec } = seeded(2);
    const noChunk = {
      ...rec,
      handles: rec.handles.map((h) => (h.handle === "S2" ? { ...h, chunkText: null } : h)),
    };
    store.seed("answer", noChunk);
    const llm = createStubLlm();
    const out = await judgeAnswer({ store, llm, clock, deadlineMs: 500 }, noChunk);
    expect(levels(out)).toEqual(["supported", "not-verified"]);
    expect(reasons(out)).toEqual([null, "missing-chunk"]);
    expect(llm.calls).toHaveLength(1);
  });

  it("carries the reason on the verdict event", async () => {
    const { store, rec } = seeded(2);
    const llm = createStubLlm({ judge: (p) => (p.includes("Claim 2") ? "huh" : "UNSUPPORTED") });
    const events: string[] = [];
    await judgeAnswer({ store, llm, clock, deadlineMs: 500 }, rec, (v) =>
      events.push(`${v.sentenceIndex}:${v.level3}:${v.reason}`),
    );
    expect(events.sort()).toEqual(["0:unsupported:null", "1:not-verified:parse"]);
  });

  it("requests the default budget, or the one given", async () => {
    const a = seeded(1);
    const llmA = createStubLlm();
    await judgeAnswer({ store: a.store, llm: llmA, clock, deadlineMs: 500 }, a.rec);
    expect(JUDGE_MAX_TOKENS).toBe(256);
    expect(llmA.calls.map((c) => c.maxTokens)).toEqual([256]);
    const b = seeded(1);
    const llmB = createStubLlm();
    await judgeAnswer({ store: b.store, llm: llmB, clock, deadlineMs: 500, maxTokens: 64 }, b.rec);
    expect(llmB.calls.map((c) => c.maxTokens)).toEqual([64]);
  });

  it("retries a compare-and-set that lost to another writer", async () => {
    const { store, rec } = seeded(1);
    const llm = createStubLlm({
      judge: async () => {
        // Another writer bumps the stored version while the judge call is in flight.
        const cur = await store.get<AnswerRecord>("answer", rec.id);
        if (cur)
          await store.compareAndSet("answer", rec.id, cur.version, {
            ...cur,
            version: cur.version + 1,
          });
        return "SUPPORTED";
      },
    });
    const out = await judgeAnswer({ store, llm, clock, deadlineMs: 500 }, rec);
    expect(levels(out)).toEqual(["supported"]);
    expect((await store.get<AnswerRecord>("answer", rec.id))?.level3).toBe("finished");
  });

  it("keeps a conflicting writer's change to a field the judge does not own", async () => {
    const { store, rec } = seeded(1);
    const llm = createStubLlm({
      judge: async () => {
        // Another writer changes `state` and bumps the version while the judge call is in flight.
        const cur = await store.get<AnswerRecord>("answer", rec.id);
        if (cur)
          await store.compareAndSet("answer", rec.id, cur.version, {
            ...cur,
            state: "failed",
            version: cur.version + 1,
          });
        return "SUPPORTED";
      },
    });
    const out = await judgeAnswer({ store, llm, clock, deadlineMs: 500 }, rec);
    const stored = await store.get<AnswerRecord>("answer", rec.id);
    expect(stored?.state).toBe("failed");
    expect(out.state).toBe("failed");
    expect(stored && levels(stored)).toEqual(["supported"]);
    expect(stored?.level3).toBe("finished");
  });

  it("decides the deadline from the injected clock", async () => {
    const { store, rec } = seeded(1);
    const llm = createStubLlm({ judge: () => "SUPPORTED" });
    const base = new Date("2026-01-01T00:00:00.000Z").getTime();
    let calls = 0;
    // Reads: deadline, start; every later read is past the deadline.
    const jumping = () => new Date(base + (++calls <= 2 ? 0 : 10_000));
    const out = await judgeAnswer({ store, llm, clock: jumping, deadlineMs: 500 }, rec);
    expect(levels(out)).toEqual(["supported"]);
    expect(out.level3).toBe("deadline");
  });

  it("closes level 3 at once when nothing is open", async () => {
    const { store, rec } = seeded(0);
    const llm = createStubLlm();
    const out = await judgeAnswer({ store, llm, clock, deadlineMs: 500 }, rec);
    expect(out.level3).toBe("finished");
    expect(llm.calls).toHaveLength(0);
  });
});
