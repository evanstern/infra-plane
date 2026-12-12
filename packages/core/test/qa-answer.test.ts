import { describe, expect, it } from "vitest";
import type { QaEvent } from "../src/app/qa.js";
import type { AnswerRecord, ConversationRecord } from "../src/domain/answer.js";
import { PortError } from "../src/ports/errors.js";
import { ask, makeQa, operator, readAnswer, typesOf } from "./support/qa-harness.js";

const sentenceEvents = (events: readonly QaEvent[]) =>
  events.flatMap((e) => (e.type === "sentence" ? [e.data] : []));

describe("the answer stream", () => {
  it("releases checked sentences, then judges in the background", async () => {
    const h = makeQa({
      answer: () => ["Backups run nightly [S1]. ", 'A restore takes "ten minutes to finish" [S1].'],
    });
    const { events, result, level3, claim } = await ask(h, "when do backups run nightly");
    expect(typesOf(events).slice(0, 4)).toEqual(["turn", "sources", "sentence", "sentence"]);
    expect(events[1]).toMatchObject({
      data: { searched: ["docs", "hypervisor"], timedOut: [], failed: [] },
    });
    const s = sentenceEvents(events);
    expect(s[0]).toMatchObject({ index: 0, uncited: false });
    expect(s[0]?.citations[0]).toMatchObject({
      handle: "S1",
      source: "docs",
      kind: "document",
      level1: "pass",
      level2: "n/a",
      level3: "checking",
      level3Reason: null,
    });
    expect(s[1]?.citations[0]).toMatchObject({ level2: "pass" });
    expect(result.answer).toMatchObject({ state: "answered", level3: "running" });

    const final = await level3;
    expect(final.level3).toBe("finished");
    expect(final.finishedAt).not.toBeNull();
    expect(final.sentences.flatMap((x) => x.citations.map((c) => c.level3))).toEqual([
      "supported",
      "supported",
    ]);
    expect(events.filter((e) => e.type === "verdict")).toHaveLength(2);
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({ level3: "finished" });
    // The conversation is free again, with the handle counter moved on.
    const conv = await h.store.get<ConversationRecord>("conversation", claim.conversation.id);
    expect(conv).toMatchObject({ runningAnswerId: null, lastHandle: 1, lastTurn: 1 });
  });

  it("uses the default judge budget, or the one given", async () => {
    const a = makeQa({ answer: () => ["Backups run nightly [S1]. "] });
    await (await ask(a, "when do backups run nightly")).level3;
    expect(a.llm.calls.filter((c) => c.purpose === "judge").map((c) => c.maxTokens)).toEqual([256]);
    const b = makeQa({ answer: () => ["Backups run nightly [S1]. "] }, { judgeMaxTokens: 64 });
    await (await ask(b, "when do backups run nightly")).level3;
    expect(b.llm.calls.filter((c) => c.purpose === "judge").map((c) => c.maxTokens)).toEqual([64]);
  });

  it("carries a null reason for supported verdicts on the verdict event and the view", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1]. "] });
    const { events, level3 } = await ask(h, "when do backups run nightly");
    await level3;
    const v = events.filter((e) => e.type === "verdict");
    expect(v[0]).toMatchObject({ data: { level3: "supported", reason: null } });
  });

  it("marks the answer cut off when the model stops at the length limit", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1]. "], stopReason: "length" });
    const { result, claim, level3 } = await ask(h, "when do backups run nightly");
    expect(result.answer).toMatchObject({ state: "answered", cutOff: true });
    await level3;
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({ cutOff: true });
  });

  it("does not mark a normal end as cut off", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1]. "] });
    const { result, level3 } = await ask(h, "when do backups run nightly");
    expect(result.answer.cutOff).toBe(false);
    expect((await level3).cutOff).toBe(false);
  });

  it("keeps a marker that arrives in a later chunk with its sentence", async () => {
    const h = makeQa({
      answer: () => ["Backups run nightly.", " [S", "1]", " Restores are fast [S1]."],
    });
    const { events } = await ask(h, "backups nightly");
    expect(sentenceEvents(events).map((s) => s.text)).toEqual([
      "Backups run nightly. [S1]",
      "Restores are fast [S1].",
    ]);
  });

  it("removes an unsupplied handle before display and flags the sentence uncited", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1]. ", "Pigs fly [S9]."] });
    const { events, level3 } = await ask(h, "backups nightly");
    const s = sentenceEvents(events);
    expect(s[1]).toMatchObject({ text: "Pigs fly.", uncited: true, citations: [] });
    expect(JSON.stringify(events)).not.toContain("S9");
    const final = await level3;
    expect(final.sentences[1]).toMatchObject({ uncited: true, droppedMarkers: 1 });
  });

  it("flags a sentence with no marker as uncited", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1]. ", "Everyone likes them."] });
    const { events } = await ask(h, "backups nightly");
    expect(sentenceEvents(events).map((s) => s.uncited)).toEqual([false, true]);
  });

  it("marks a failed quote unsupported before display and does not judge it", async () => {
    const h = makeQa({
      answer: () => [
        "Backups run nightly [S1]. ",
        'It says "a sentence that is nowhere in it" [S1].',
      ],
    });
    const { events, level3 } = await ask(h, "backups nightly");
    const s = sentenceEvents(events);
    expect(s[1]?.citations[0]).toMatchObject({ level2: "fail", level3: "unsupported" });
    await level3;
    // One judge call: the passing citation only.
    expect(h.llm.calls.filter((c) => c.purpose === "judge")).toHaveLength(1);
  });

  it("writes the record through its states and persists no chunk text while streaming", async () => {
    let seen: AnswerRecord | null = null;
    const h = makeQa({ answer: () => ["Backups run nightly [S1]."] });
    const claim = await h.qa.claim(operator, { question: "backups nightly" });
    const result = await h.qa.run(claim, (e) => {
      if (e.type === "sentence") void readAnswer(h, claim.answer.id).then((r) => (seen = r));
    });
    await new Promise((r) => setTimeout(r, 5));
    expect(seen).toMatchObject({
      state: "streaming",
      level3: "pending",
      handles: [],
      sentences: [],
    });
    expect(result.answer).toMatchObject({ state: "answered", level3: "running", version: 2 });
    const final = await result.level3;
    expect(final.version).toBeGreaterThan(2);
    // Only cited text is kept; the uncited network chunk is not stored.
    expect(final.handles.filter((x) => x.chunkText !== null).map((x) => x.handle)).toEqual(["S1"]);
  });

  it("stores the question as typed and the sources named", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1]."] });
    const { result } = await ask(h, "  Backups   nightly?  ");
    expect(result.answer.question).toBe("  Backups   nightly?  ");
    expect(result.answer.sources).toEqual({
      routed: ["docs", "hypervisor"],
      timedOut: [],
      failed: [],
      optedIn: [],
    });
  });
});

describe("handles across turns", () => {
  it("continues numbering, carries cited chunks and never reuses a handle (SC-007)", async () => {
    const h = makeQa({
      answer: (m) => {
        const last = m.at(-1)?.content ?? "";
        return last.includes("gateway")
          ? ["The gateway is static [S2]. ", "Backups too [S1]."]
          : ["Backups run nightly [S1]."];
      },
    });
    const t1 = await ask(h, "backups nightly");
    await t1.level3;
    const t2 = await ask(h, "gateway routing", { conversationId: t1.claim.conversation.id });
    const a2 = await t2.level3;
    expect(a2.turn).toBe(2);
    expect(a2.handles.map((x) => [x.handle, x.carried, x.itemId])).toEqual([
      ["S1", true, "runbook"],
      ["S2", false, "network"],
    ]);
    const prompt = h.llm.calls.filter((c) => c.purpose === "answer").at(-1)?.messages ?? [];
    const user = prompt.at(-1)?.content ?? "";
    expect(user.indexOf("[S1]")).toBeLessThan(user.indexOf("[S2]"));
    expect(user).toContain("Backups run nightly at 02:00");
    // The earlier answer rides as history, with its marker, never as a source.
    expect(
      prompt.some((m) => m.role === "assistant" && m.content === "Backups run nightly [S1]."),
    ).toBe(true);
    expect(sentenceEvents(t2.events).map((s) => s.citations.map((c) => c.handle))).toEqual([
      ["S2"],
      ["S1"],
    ]);
    const conv = await h.store.get<ConversationRecord>("conversation", t1.claim.conversation.id);
    expect(conv?.lastHandle).toBe(2);

    // A third turn: new chunks continue from S3; every handle maps to one chunk.
    const t3 = await ask(h, "backups nightly", { conversationId: t1.claim.conversation.id });
    const a3 = await t3.level3;
    const map = new Map<string, string>();
    for (const a of [await readAnswer(h, t1.claim.answer.id), a2, a3]) {
      for (const x of a.handles) {
        const key = `${x.itemId}`;
        expect(map.get(x.handle) ?? key).toBe(key);
        map.set(x.handle, key);
      }
    }
    const newHandles = a3.handles.filter((x) => !x.carried).map((x) => x.handle);
    for (const n of newHandles) expect(Number(n.slice(1))).toBeGreaterThan(2);
  });

  it("does not carry the handles of a retracted turn", async () => {
    let call = 0;
    const h = makeQa({
      answer: () => (++call === 1 ? ["No markers at all."] : ["Backups run nightly [S1]."]),
    });
    const t1 = await ask(h, "backups nightly");
    expect(t1.result.answer.retracted).toBe(true);
    const t2 = await ask(h, "backups nightly", { conversationId: t1.claim.conversation.id });
    // S1 was reserved by the retracted turn; this turn's chunk gets a new number.
    expect(t2.result.answer.handles.map((x) => [x.handle, x.carried])).toEqual([["S2", false]]);
  });

  it("drops the oldest carried chunks when carried chunks alone reach 12", async () => {
    const items = Array.from({ length: 14 }, (_, i) => ({
      id: `d${i}`,
      content: `topic${i} alpha`,
    }));
    const h = makeQa({
      answer: (m) => {
        const user = m.at(-1)?.content ?? "";
        return [[...user.matchAll(/\[(S\d+)\]/g)].map((x) => `Fact [${x[1]}].`).join(" ")];
      },
    });
    // Replace the document source's items through a fresh source set.
    const { createStubSource } = await import("./support/stub-source.js");
    const { createQa } = await import("../src/app/qa.js");
    const docs = createStubSource({ name: "docs", items });
    const qa = createQa({
      store: h.store,
      llm: h.llm,
      sources: [docs],
      sourceDeadlineMs: 200,
      maxTurns: 10,
      clock: () => new Date(),
      judgeDeadlineMs: 500,
    });
    const claim1 = await qa.claim(operator, { question: "alpha" });
    const r1 = await qa.run(claim1);
    await r1.level3;
    const claim2 = await qa.claim(operator, {
      question: "alpha",
      conversationId: claim1.conversation.id,
    });
    const r2 = await qa.run(claim2);
    await r2.level3;
    const claim3 = await qa.claim(operator, {
      question: "alpha",
      conversationId: claim1.conversation.id,
    });
    const r3 = await qa.run(claim3);
    const handles = r3.answer.handles;
    // 16-chunk budget: at most 12 carried. Chunks that repeat a kept carried chunk are not
    // re-added (spec 021), so the new count depends on what the query returns again.
    expect(handles.filter((x) => x.carried).length).toBeLessThanOrEqual(12);
    expect(handles.length).toBeLessThanOrEqual(16);
    expect(new Set(handles.map((x) => x.handle)).size).toBe(handles.length);
    await r3.level3;
  });
});

describe("abstention", () => {
  it("abstains early on NO_SUPPORTED_ANSWER, before any sentence", async () => {
    const h = makeQa({ answer: () => ["NO_SUPPORTED_ANSWER"] });
    const { events, result } = await ask(h, "backups nightly");
    expect(typesOf(events)).toEqual(["turn", "sources", "abstain"]);
    expect(events[2]).toMatchObject({
      data: { reason: "no-support", retract: false, searched: ["docs", "hypervisor"] },
    });
    expect(result.answer).toMatchObject({
      state: "abstained",
      abstainReason: "no-support",
      retracted: false,
      level3: "finished",
    });
  });

  it("retracts late when every citation failed level 1", async () => {
    const h = makeQa({ answer: () => ["Pigs fly [S9]."] });
    const { events, result } = await ask(h, "backups nightly");
    expect(typesOf(events)).toEqual(["turn", "sources", "sentence", "abstain"]);
    expect(events[3]).toMatchObject({ data: { reason: "all-citations-failed", retract: true } });
    expect(result.answer).toMatchObject({ state: "abstained", retracted: true });
    expect(result.answer.sentences).toHaveLength(1);
    expect(events.some((e) => e.type === "verdict")).toBe(false);
  });

  it("retracts late when every citation failed level 2", async () => {
    const h = makeQa({ answer: () => ['It says "a sentence that is nowhere in it" [S1].'] });
    const { events } = await ask(h, "backups nightly");
    expect(events.at(-1)).toMatchObject({
      type: "abstain",
      data: { reason: "all-citations-failed", retract: true },
    });
  });

  it("retracts late, as uncited, when no sentence is cited at all", async () => {
    const h = makeQa({ answer: () => ["Backups happen. They are nightly."] });
    const { events, result } = await ask(h, "backups nightly");
    expect(events.at(-1)).toMatchObject({
      type: "abstain",
      data: { reason: "uncited", retract: true },
    });
    expect(result.answer.retracted).toBe(true);
    expect(h.llm.calls.filter((c) => c.purpose === "judge")).toHaveLength(0);
  });

  it("retracts when the model gives up after answering", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1].\n\nNO_SUPPORTED_ANSWER"] });
    const { events } = await ask(h, "backups nightly");
    expect(events.at(-1)).toMatchObject({ data: { reason: "no-support", retract: true } });
  });

  it("makes no model call when no source has a hit", async () => {
    const h = makeQa();
    const { events, result } = await ask(h, "zebra");
    expect(h.llm.calls).toHaveLength(0);
    expect(events.at(-1)).toMatchObject({ data: { reason: "no-hits", retract: false } });
    expect(result.answer.state).toBe("abstained");
  });

  it("abstains with sources-down, and makes no model call, when every source is down", async () => {
    const h = makeQa();
    h.docs.down = true;
    h.live.down = true;
    const { events, result } = await ask(h, "backups");
    expect(h.llm.calls).toHaveLength(0);
    expect(events[1]).toMatchObject({ data: { failed: ["docs", "hypervisor"] } });
    expect(events.at(-1)).toMatchObject({ data: { reason: "sources-down" } });
    expect(result.answer.sources.failed).toEqual(["docs", "hypervisor"]);
  });
});

describe("model failure", () => {
  it("model-unavailable when the stream fails before any text; conversation is freed", async () => {
    const h = makeQa({ failAnswer: "Unreachable" });
    const { events, result, claim } = await ask(h, "backups nightly");
    expect(events.at(-1)).toMatchObject({ type: "error", data: { code: "model-unavailable" } });
    expect(result.answer.state).toBe("model-unavailable");
    expect(result.answer.handles.every((x) => x.chunkText === null)).toBe(true);
    const next = await h.qa.claim(operator, {
      question: "again",
      conversationId: claim.conversation.id,
    });
    expect(next.answer.turn).toBe(2);
  });

  it("a Forbidden model call ends model-unavailable and names the credentials", async () => {
    const h = makeQa({ failAnswer: "Forbidden" });
    const { events, result } = await ask(h, "backups nightly");
    expect(events.at(-1)).toMatchObject({
      type: "error",
      data: { code: "model-unavailable", message: expect.stringContaining("IP_LLM_API_KEY") },
    });
    expect(events.at(-1)).toMatchObject({
      data: { message: expect.stringContaining("refused its credentials") },
    });
    expect(result.answer.state).toBe("model-unavailable");
  });

  it("a Forbidden source degrades like any failed source and the turn continues", async () => {
    const h = makeQa();
    h.docs.down = true;
    h.docs.downCode = "Forbidden";
    const { events, result } = await ask(h, "backups nightly");
    expect(events[1]).toMatchObject({ data: { failed: ["docs"] } });
    expect(result.answer.sources.failed).toEqual(["docs"]);
  });

  it("model-unavailable with no model configured, naming the retrieved sources", async () => {
    const h = makeQa({}, { llm: null });
    const { events, result } = await ask(h, "backups nightly");
    const err = events.at(-1);
    expect(err).toMatchObject({ type: "error", data: { code: "model-unavailable" } });
    expect(JSON.stringify(err)).toContain("Backup runbook");
    expect(result.answer.state).toBe("model-unavailable");
  });

  it("a broken stream keeps released sentences and settles their open citations", async () => {
    const h = makeQa({
      answer: () => ["Backups run nightly [S1]. ", "More"],
      failAfter: "Invalid",
    });
    const { events, result } = await ask(h, "backups nightly");
    expect(result.answer.state).toBe("model-unavailable");
    expect(result.answer.sentences[0]?.citations[0]?.level3).toBe("not-verified");
    expect(result.answer.sentences[0]?.citations[0]?.level3Reason).toBe("stopped");
    const verdicts = events.filter((e) => e.type === "verdict");
    expect(verdicts).toHaveLength(1);
    expect(verdicts[0]).toMatchObject({ data: { level3: "not-verified", reason: "stopped" } });
  });

  it("an unexpected error records failed and frees the conversation", async () => {
    const h = makeQa();
    h.llm.stream = () => {
      throw new Error("boom");
    };
    const { events, result, claim } = await ask(h, "backups nightly");
    expect(result.answer.state).toBe("failed");
    expect(events.at(-1)).toMatchObject({ data: { code: "internal" } });
    const conv = await h.store.get<ConversationRecord>("conversation", claim.conversation.id);
    expect(conv?.runningAnswerId).toBeNull();
  });
});

describe("onJudgeError", () => {
  const failVerdictWrites = (h: ReturnType<typeof makeQa>) => {
    const real = h.store.compareAndSet.bind(h.store);
    const isAnswer = (r: unknown): r is AnswerRecord =>
      typeof r === "object" && r !== null && "sentences" in r;
    h.store.compareAndSet = async (kind, id, version, next) => {
      if (
        isAnswer(next) &&
        next.state === "answered" &&
        next.sentences.some((s) => s.citations.some((c) => c.level3 !== "checking"))
      ) {
        throw new PortError("Unreachable", "store down");
      }
      return real(kind, id, version, next);
    };
  };

  it("is called once with the answer id and code when the judge store write fails", async () => {
    const calls: { answerId: string; code: string }[] = [];
    const h = makeQa(
      { answer: () => ["Backups run nightly [S1]. "] },
      { onJudgeError: (e) => calls.push(e) },
    );
    failVerdictWrites(h);
    const { result } = await ask(h, "backups nightly");
    await result.level3;
    expect(calls).toEqual([{ answerId: result.answer.id, code: "Unreachable" }]);
  });

  it("does not break the turn when the hook throws", async () => {
    const h = makeQa(
      { answer: () => ["Backups run nightly [S1]. "] },
      {
        onJudgeError: () => {
          throw new Error("hook broke");
        },
      },
    );
    failVerdictWrites(h);
    const { result } = await ask(h, "backups nightly");
    await expect(result.level3).resolves.toMatchObject({ id: result.answer.id });
  });
});

describe("heading entries (spec 016)", () => {
  it("releases a heading as a label: no citations, not uncited, markers stripped", async () => {
    const h = makeQa({ answer: () => ["## Backups\nBackups run nightly [S1]. "] });
    const { events, claim, level3 } = await ask(h, "when do backups run nightly");
    const s = sentenceEvents(events);
    expect(s[0]).toMatchObject({
      index: 0,
      text: "Backups",
      heading: true,
      uncited: false,
      citations: [],
    });
    expect(s[1]).toMatchObject({ index: 1, heading: false, uncited: false });
    await level3;
    const rec = await readAnswer(h, claim.answer.id);
    expect(rec.sentences[0]).toMatchObject({
      text: "Backups",
      heading: true,
      uncited: false,
      droppedMarkers: 0,
      citations: [],
    });
    expect(rec.sentences[1]).toMatchObject({ heading: false });
    expect(rec.state).toBe("answered");
  });

  it("treats a bold-only line as a heading", async () => {
    const h = makeQa({ answer: () => ["**Backups:**\nBackups run nightly [S1]. "] });
    const { events } = await ask(h, "when do backups run nightly");
    expect(sentenceEvents(events)[0]).toMatchObject({ text: "Backups:", heading: true });
  });

  it("treats a heading that carries a marker as an ordinary sentence", async () => {
    const h = makeQa({ answer: () => ["## Backups [S1]\nBackups run nightly [S1]. "] });
    const { events } = await ask(h, "when do backups run nightly");
    const s = sentenceEvents(events);
    expect(s[0]).toMatchObject({ heading: false, uncited: false });
    expect(s[0]?.citations).toHaveLength(1);
  });

  it("does not split after e.g.", async () => {
    const h = makeQa({ answer: () => ["Use a tool, e.g. restic, for backups [S1]. "] });
    const { events } = await ask(h, "when do backups run nightly");
    expect(sentenceEvents(events)).toHaveLength(1);
  });
});
