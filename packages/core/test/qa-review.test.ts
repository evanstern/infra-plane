// US4 (spec 007): listing and reading conversations and answers, by actor.
import { describe, expect, it } from "vitest";
import { answerView, createQaReview, type QaReview } from "../src/app/qa-review.js";
import type { AnswerRecord } from "../src/domain/answer.js";
import { agent, ask, makeQa, operator, otherOperator, readAnswer } from "./support/qa-harness.js";

const otherAgent = { kind: "agent", keyId: "key-2" } as const;
const answerLines = (): readonly string[] => [
  "Backups run nightly [S1]. ",
  "Restores are fast [S1].",
];

const setup = () => {
  const h = makeQa({ answer: answerLines });
  const review: QaReview = createQaReview(h.store);
  return { h, review };
};

describe("listConversations", () => {
  it("shows an operator every conversation, newest first, with first question and turn count", async () => {
    const { h, review } = setup();
    const a = await ask(h, "when do backups run?", { actor: operator });
    await ask(h, "and restores?", {
      actor: operator,
      conversationId: a.claim.conversation.id,
    });
    await h.qa.idle();
    const b = await ask(h, "backups by agent?", { actor: agent });
    await h.qa.idle();
    const page = await review.listConversations(operator);
    expect(page.nextCursor).toBeNull();
    expect(page.items.map((i) => i.conversationId)).toEqual([
      b.claim.conversation.id,
      a.claim.conversation.id,
    ]);
    expect(page.items[1]).toMatchObject({
      firstQuestion: "when do backups run?",
      turnCount: 2,
      running: false,
      actor: operator,
    });
    expect(page.items[0]).toMatchObject({ actor: agent, turnCount: 1 });
    expect(typeof page.items[1]?.lastTurnAt).toBe("string");
  });

  it("gives an agent only the conversations of its own key", async () => {
    const { h, review } = setup();
    await ask(h, "operator question about backups", { actor: operator });
    const mine = await ask(h, "agent one backups", { actor: agent });
    await ask(h, "agent two backups", { actor: otherAgent });
    await h.qa.idle();
    const page = await review.listConversations(agent);
    expect(page.items.map((i) => i.conversationId)).toEqual([mine.claim.conversation.id]);
    expect((await review.listConversations(otherAgent)).items).toHaveLength(1);
  });

  it("refuses an actor that is neither operator nor agent", async () => {
    const { review } = setup();
    for (const actor of [{ kind: "anonymous" }, { kind: "system" }] as const) {
      await expect(review.listConversations(actor)).rejects.toMatchObject({ code: "forbidden" });
    }
  });

  it("pages with a cursor", async () => {
    const { h, review } = setup();
    for (let i = 0; i < 3; i++) await ask(h, `backups ${i}`, { actor: operator });
    await h.qa.idle();
    const first = await review.listConversations(operator, { limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await review.listConversations(operator, {
      limit: 2,
      cursor: first.nextCursor as string,
    });
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
  });
});

describe("getConversation", () => {
  it("returns the turns in order with sources, citations and final level 3 results", async () => {
    const { h, review } = setup();
    const t1 = await ask(h, "when do backups run?", { actor: agent });
    await t1.level3;
    const id = t1.claim.conversation.id;
    const t2 = await ask(h, "how long do restores take?", { actor: agent, conversationId: id });
    await t2.level3;
    const view = await review.getConversation(agent, id);
    expect(view.turnCount).toBe(2);
    expect(view.turns.map((t) => t.turn)).toEqual([1, 2]);
    expect(view.turns.map((t) => t.question)).toEqual([
      "when do backups run?",
      "how long do restores take?",
    ]);
    const first = view.turns[0];
    expect(first).toMatchObject({
      state: "answered",
      actor: agent,
      level3: "finished",
      retracted: false,
      abstain: null,
    });
    expect(first?.sources.searched).toEqual(["docs", "hypervisor"]);
    expect(first?.sentences).toHaveLength(2);
    const cite = first?.sentences[0]?.citations[0];
    expect(cite).toMatchObject({ handle: "S1", source: "docs", level1: "pass" });
    expect(["supported", "unsupported", "not-verified"]).toContain(cite?.level3);
  });

  it("lets an operator read an agent's conversation, and an agent not an operator's", async () => {
    const { h, review } = setup();
    const a = await ask(h, "backups by agent", { actor: agent });
    const o = await ask(h, "backups by operator", { actor: operator });
    await h.qa.idle();
    expect((await review.getConversation(operator, a.claim.conversation.id)).turns).toHaveLength(1);
    expect(
      (await review.getConversation(otherOperator, o.claim.conversation.id)).turns,
    ).toHaveLength(1);
    await expect(review.getConversation(agent, o.claim.conversation.id)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(review.getConversation(otherAgent, a.claim.conversation.id)).rejects.toMatchObject(
      { code: "forbidden" },
    );
    await expect(
      review.getConversation({ kind: "anonymous" }, a.claim.conversation.id),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("refuses an unknown or malformed id", async () => {
    const { review } = setup();
    await expect(review.getConversation(operator, "nope")).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(
      review.getConversation(
        operator,
        "urn:infra-plane:conversation:01900000-0000-7000-8000-0000000000ff",
      ),
    ).rejects.toMatchObject({ code: "not-found" });
  });

  it("shows a retracted turn as an abstention and exposes none of its sentence text", async () => {
    const { h, review } = setup();
    const t = await ask(h, "when do backups run?", { actor: operator });
    await t.level3;
    const rec = await readAnswer(h, t.claim.answer.id);
    expect(rec.sentences.length).toBeGreaterThan(0);
    h.store.seed("answer", {
      ...rec,
      version: rec.version + 1,
      state: "abstained",
      retracted: true,
      abstainReason: "all-citations-failed",
    } satisfies AnswerRecord);
    const view = await review.getConversation(operator, t.claim.conversation.id);
    const turn = view.turns[0];
    expect(turn).toMatchObject({
      state: "abstained",
      retracted: true,
      abstain: { reason: "all-citations-failed", searched: ["docs", "hypervisor"] },
      sentences: [],
    });
    const json = JSON.stringify(view);
    for (const s of rec.sentences) expect(json).not.toContain(s.text);
    const one = await review.getAnswer(operator, rec.id);
    expect(one.sentences).toEqual([]);
  });

  it("shows an early abstention with its reason and sources", async () => {
    const { h, review } = setup();
    const t = await ask(h, "zebra", { actor: operator });
    const view = await review.getConversation(operator, t.claim.conversation.id);
    expect(view.turns[0]).toMatchObject({
      state: "abstained",
      retracted: false,
      abstain: { reason: "no-hits", searched: ["docs", "hypervisor"] },
      sentences: [],
    });
  });

  it("reads a streaming answer in its current state", async () => {
    const { h, review } = setup();
    const claim = await h.qa.claim(operator, { question: "when do backups run?" });
    const view = await review.getConversation(operator, claim.conversation.id);
    expect(view.running).toBe(true);
    expect(view.turns[0]).toMatchObject({ state: "streaming", level3: "pending", sentences: [] });
    const one = await review.getAnswer(operator, claim.answer.id);
    expect(one.state).toBe("streaming");
  });
});

describe("getAnswer", () => {
  it("returns one answer to its owner and refuses another actor", async () => {
    const { h, review } = setup();
    const t = await ask(h, "when do backups run?", { actor: agent });
    await t.level3;
    const id = t.claim.answer.id;
    expect(await review.getAnswer(agent, id)).toMatchObject({ answerId: id, turn: 1 });
    expect(await review.getAnswer(operator, id)).toMatchObject({ answerId: id });
    await expect(review.getAnswer(otherAgent, id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(review.getAnswer(operator, "bad")).rejects.toMatchObject({ code: "not-found" });
    await expect(
      review.getAnswer(operator, "urn:infra-plane:answer:01900000-0000-7000-8000-0000000000ff"),
    ).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("freshness visibility", () => {
  it("follows the review rule: operator any answer, agent its own, others refused", async () => {
    const { h } = setup();
    const t = await ask(h, "when do backups run?", { actor: agent });
    await t.level3;
    const id = t.claim.answer.id;
    expect((await h.qa.freshness(agent, id)).length).toBeGreaterThan(0);
    expect((await h.qa.freshness(operator, id)).length).toBeGreaterThan(0);
    await expect(h.qa.freshness(otherAgent, id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(h.qa.freshness({ kind: "anonymous" }, id)).rejects.toMatchObject({
      code: "forbidden",
    });
  });
});

describe("answerView tool calls", () => {
  it("carries the record's tool calls, and leaves the field out when there are none", async () => {
    const { h } = setup();
    const a = await ask(h, "when do backups run?", { actor: operator });
    await h.qa.idle();
    const rec = await readAnswer(h, a.claim.answer.id);
    expect("toolCalls" in answerView(rec)).toBe(false);
    const step = {
      callId: "call-1",
      operation: "get_vm",
      arguments: { vm: "vm-example-01" },
      state: "succeeded" as const,
      durationMs: 12,
      summary: "vm-example-01 running",
      handle: "S2",
    };
    expect(answerView({ ...rec, toolCalls: [step] }).toolCalls).toEqual([step]);
  });
});
