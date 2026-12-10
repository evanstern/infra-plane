import { describe, expect, it } from "vitest";
import { isQaError } from "../src/app/qa.js";
import type { ConversationRecord } from "../src/domain/answer.js";
import { PortError } from "../src/ports/errors.js";
import { agent, ask, makeQa, operator, otherOperator, readAnswer } from "./support/qa-harness.js";

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    if (isQaError(e)) return e.code;
    throw e;
  }
};

describe("claiming a turn", () => {
  it("turn 1 creates the conversation and a streaming answer record", async () => {
    const h = makeQa();
    const c = await h.qa.claim(operator, { question: "How do backups run?" });
    expect(c.answer).toMatchObject({
      turn: 1,
      state: "streaming",
      level3: "pending",
      question: "How do backups run?",
      conversationId: c.conversation.id,
    });
    const conv = await h.store.get<ConversationRecord>("conversation", c.conversation.id);
    expect(conv).toMatchObject({
      lastTurn: 1,
      lastHandle: 0,
      runningAnswerId: c.answer.id,
      firstQuestion: "How do backups run?",
    });
    expect(await readAnswer(h, c.answer.id)).toMatchObject({ state: "streaming" });
  });

  it("truncates the first question for the list but stores it whole in the answer", async () => {
    const h = makeQa();
    const q = "q".repeat(500);
    const c = await h.qa.claim(operator, { question: q });
    expect(c.conversation.firstQuestion).toHaveLength(200);
    expect(c.answer.question).toBe(q);
  });

  it("a follow-up claims turn N+1 once the previous turn is done", async () => {
    const h = makeQa();
    const first = await ask(h, "backups nightly");
    const c = await h.qa.claim(operator, {
      question: "and restores",
      conversationId: first.claim.conversation.id,
    });
    expect(c.answer.turn).toBe(2);
    expect(c.conversation.lastTurn).toBe(2);
    expect(c.conversation.runningAnswerId).toBe(c.answer.id);
  });

  it("refuses a second turn while one runs (409)", async () => {
    const h = makeQa();
    const c = await h.qa.claim(operator, { question: "one" });
    expect(
      await code(h.qa.claim(operator, { question: "two", conversationId: c.conversation.id })),
    ).toBe("turn-running");
  });

  it("two concurrent follow-ups yield exactly one claim", async () => {
    const h = makeQa();
    const first = await ask(h, "backups nightly");
    const id = first.claim.conversation.id;
    const results = await Promise.all([
      code(h.qa.claim(operator, { question: "a", conversationId: id })),
      code(h.qa.claim(operator, { question: "b", conversationId: id })),
    ]);
    expect(results.sort()).toEqual(["ok", "turn-running"]);
  });

  it("maps a lost compare-and-set to a running-turn refusal", async () => {
    const h = makeQa();
    const first = await ask(h, "backups nightly");
    const real = h.store.transact.bind(h.store);
    h.store.transact = () => Promise.reject(new PortError("VersionConflict", "lost"));
    expect(
      await code(
        h.qa.claim(operator, { question: "x", conversationId: first.claim.conversation.id }),
      ),
    ).toBe("turn-running");
    h.store.transact = real;
  });

  it("refuses another actor (403), whether operator or agent", async () => {
    const h = makeQa();
    const first = await ask(h, "backups nightly");
    const id = first.claim.conversation.id;
    expect(await code(h.qa.claim(otherOperator, { question: "x", conversationId: id }))).toBe(
      "forbidden",
    );
    expect(await code(h.qa.claim(agent, { question: "x", conversationId: id }))).toBe("forbidden");
  });

  it("refuses an unknown conversation (404) before checking the owner", async () => {
    const h = makeQa();
    expect(
      await code(
        h.qa.claim(operator, {
          question: "x",
          conversationId: "urn:infra-plane:conversation:01900000-0000-7000-8000-000000000000",
        }),
      ),
    ).toBe("not-found");
    expect(await code(h.qa.claim(operator, { question: "x", conversationId: "nonsense" }))).toBe(
      "not-found",
    );
  });

  it("refuses past the turn limit (409) and leaves the conversation alone", async () => {
    const h = makeQa({}, { maxTurns: 2 });
    const t1 = await ask(h, "backups nightly");
    const id = t1.claim.conversation.id;
    await ask(h, "backups again", { conversationId: id });
    expect(await code(h.qa.claim(operator, { question: "third", conversationId: id }))).toBe(
      "turn-limit",
    );
    const conv = await h.store.get<ConversationRecord>("conversation", id);
    expect(conv?.lastTurn).toBe(2);
    expect(conv?.runningAnswerId).toBeNull();
  });

  it("refuses empty and over-long questions (400)", async () => {
    const h = makeQa();
    expect(await code(h.qa.claim(operator, { question: "   " }))).toBe("bad-input");
    expect(await code(h.qa.claim(operator, { question: "q".repeat(2001) }))).toBe("bad-input");
    expect(await code(h.qa.claim(operator, { question: "q".repeat(2000) }))).toBe("ok");
  });

  it("refuses an actor that is neither operator nor agent", async () => {
    const h = makeQa();
    expect(await code(h.qa.claim({ kind: "anonymous" }, { question: "x" }))).toBe("forbidden");
  });
});
