// US2 (spec 007): every abstain reason, its event, and what the answer record stores.
import { describe, expect, it } from "vitest";
import type { QaEvent } from "../src/app/qa.js";
import { ask, makeQa, readAnswer, typesOf } from "./support/qa-harness.js";

const modelCalls = (h: ReturnType<typeof makeQa>) =>
  h.llm.calls.filter((c) => c.purpose === "answer");

const abstainOf = (events: readonly QaEvent[]) => {
  const found = events.filter((e) => e.type === "abstain");
  expect(found).toHaveLength(1);
  return found[0];
};

describe("abstain reasons", () => {
  it("no-hits: early, no model call, record stores the reason", async () => {
    const h = makeQa();
    const { events, claim } = await ask(h, "zebra");
    expect(h.llm.calls).toHaveLength(0);
    expect(typesOf(events)).toEqual(["turn", "sources", "abstain"]);
    expect(abstainOf(events)).toMatchObject({
      data: { reason: "no-hits", retract: false, searched: ["docs", "hypervisor"] },
    });
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      state: "abstained",
      abstainReason: "no-hits",
      retracted: false,
      sentences: [],
      level3: "finished",
    });
  });

  it("sources-down: every source failed, no model call, sources named as failed", async () => {
    const h = makeQa();
    h.docs.down = true;
    h.live.down = true;
    const { events, claim } = await ask(h, "backups");
    expect(h.llm.calls).toHaveLength(0);
    expect(abstainOf(events)).toMatchObject({
      data: { reason: "sources-down", retract: false, searched: ["docs", "hypervisor"] },
    });
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      abstainReason: "sources-down",
      retracted: false,
      sources: { routed: ["docs", "hypervisor"], timedOut: [], failed: ["docs", "hypervisor"] },
    });
  });

  it("sources-down: a mix of timed-out and failed sources counts as every source down", async () => {
    const h = makeQa();
    h.docs.delayMs = 5000;
    h.live.down = true;
    const { events, claim } = await ask(h, "backups");
    expect(h.llm.calls).toHaveLength(0);
    expect(events[1]).toMatchObject({
      data: { searched: ["docs", "hypervisor"], timedOut: ["docs"], failed: ["hypervisor"] },
    });
    expect(abstainOf(events)).toMatchObject({ data: { reason: "sources-down" } });
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      abstainReason: "sources-down",
      sources: { timedOut: ["docs"], failed: ["hypervisor"] },
    });
  });

  it("no-hits (not sources-down): one source down, the other answers with no hit", async () => {
    const h = makeQa();
    h.docs.down = true;
    const { events } = await ask(h, "zebra");
    expect(h.llm.calls).toHaveLength(0);
    expect(abstainOf(events)).toMatchObject({ data: { reason: "no-hits", retract: false } });
  });

  it("no-support, early: NO_SUPPORTED_ANSWER before any sentence", async () => {
    const h = makeQa({ answer: () => ["NO_SUPPORTED_ANSWER"] });
    const { events, claim } = await ask(h, "backups nightly");
    expect(modelCalls(h)).toHaveLength(1);
    expect(typesOf(events)).toEqual(["turn", "sources", "abstain"]);
    expect(abstainOf(events)).toMatchObject({ data: { reason: "no-support", retract: false } });
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      abstainReason: "no-support",
      retracted: false,
    });
  });

  it("no-support, early: an empty model reply", async () => {
    const h = makeQa({ answer: () => [] });
    const { events, claim } = await ask(h, "backups nightly");
    expect(abstainOf(events)).toMatchObject({ data: { reason: "no-support", retract: false } });
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      state: "abstained",
      abstainReason: "no-support",
    });
  });

  it("no-support, late: sentences were released, then the model gave up; retract", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1].\n\nNO_SUPPORTED_ANSWER"] });
    const { events, claim } = await ask(h, "backups nightly");
    expect(typesOf(events)).toEqual(["turn", "sources", "sentence", "abstain"]);
    expect(abstainOf(events)).toMatchObject({ data: { reason: "no-support", retract: true } });
    expect(events.some((e) => e.type === "verdict")).toBe(false);
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      abstainReason: "no-support",
      retracted: true,
    });
  });

  it("all-citations-failed, late: level 1 failure on every citation; retract", async () => {
    const h = makeQa({ answer: () => ["Pigs fly [S9]."] });
    const { events, claim } = await ask(h, "backups nightly");
    expect(abstainOf(events)).toMatchObject({
      data: { reason: "all-citations-failed", retract: true },
    });
    expect(h.llm.calls.filter((c) => c.purpose === "judge")).toHaveLength(0);
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      abstainReason: "all-citations-failed",
      retracted: true,
    });
  });

  it("all-citations-failed, late: level 2 failure on every citation; retract", async () => {
    const h = makeQa({ answer: () => ['It says "a sentence that is nowhere in it" [S1].'] });
    const { events, claim } = await ask(h, "backups nightly");
    expect(abstainOf(events)).toMatchObject({
      data: { reason: "all-citations-failed", retract: true },
    });
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      abstainReason: "all-citations-failed",
      retracted: true,
    });
  });

  it("uncited, late: no sentence carries a marker; retract, never judged", async () => {
    const h = makeQa({ answer: () => ["Backups happen. They are nightly."] });
    const { events, claim } = await ask(h, "backups nightly");
    expect(abstainOf(events)).toMatchObject({ data: { reason: "uncited", retract: true } });
    expect(h.llm.calls.filter((c) => c.purpose === "judge")).toHaveLength(0);
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      abstainReason: "uncited",
      retracted: true,
    });
  });

  it("a late abstention keeps the sources named and frees the conversation", async () => {
    const h = makeQa({ answer: () => ["Backups happen."] });
    const { claim } = await ask(h, "backups nightly");
    const rec = await readAnswer(h, claim.answer.id);
    expect(rec.sources.routed).toEqual(["docs", "hypervisor"]);
    const next = await ask(h, "backups again", { conversationId: claim.conversation.id });
    expect(next.claim.answer.turn).toBe(2);
  });

  it("an answered turn stores no abstain reason and is not retracted", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1]."] });
    const { result, level3 } = await ask(h, "backups nightly");
    await level3;
    expect(result.answer).toMatchObject({ abstainReason: null, retracted: false });
  });
});

describe("abstention ignores headings (spec 016)", () => {
  it("no-support, late: an answer of only headings is withdrawn", async () => {
    const h = makeQa({ answer: () => ["## Backups\n\n**Restores**\n"] });
    const { events, claim } = await ask(h, "backups nightly");
    expect(abstainOf(events)).toMatchObject({ data: { reason: "no-support", retract: true } });
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      state: "abstained",
      abstainReason: "no-support",
      retracted: true,
    });
  });

  it("uncited counts non-heading sentences only", async () => {
    const h = makeQa({ answer: () => ["## Backups\nBackups happen nightly."] });
    const { events } = await ask(h, "backups nightly");
    expect(abstainOf(events)).toMatchObject({ data: { reason: "uncited", retract: true } });
  });
});

describe("cutOff on abstention (spec 015, FR-003)", () => {
  it("late no-support after a length stop records cutOff on the answer and the result", async () => {
    const h = makeQa({
      answer: () => ["Backups run nightly [S1].\n\nNO_SUPPORTED_ANSWER"],
      stopReason: "length",
    });
    const { result, claim } = await ask(h, "backups nightly");
    expect(result.answer).toMatchObject({ state: "abstained", cutOff: true });
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      abstainReason: "no-support",
      cutOff: true,
    });
  });

  it("uncited after a length stop records cutOff", async () => {
    const h = makeQa({ answer: () => ["Backups happen. They are nightly."], stopReason: "length" });
    const { claim } = await ask(h, "backups nightly");
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      abstainReason: "uncited",
      cutOff: true,
    });
  });

  it("all-citations-failed after a length stop records cutOff", async () => {
    const h = makeQa({ answer: () => ["Pigs fly [S9]."], stopReason: "length" });
    const { claim } = await ask(h, "backups nightly");
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      abstainReason: "all-citations-failed",
      cutOff: true,
    });
  });

  it("an empty reply cut off at the limit records cutOff", async () => {
    const h = makeQa({ answer: () => [], stopReason: "length" });
    const { claim } = await ask(h, "backups nightly");
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      abstainReason: "no-support",
      cutOff: true,
    });
  });

  it("a normal end that abstains leaves cutOff false", async () => {
    const h = makeQa({ answer: () => ["Backups happen. They are nightly."] });
    const { claim } = await ask(h, "backups nightly");
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({ cutOff: false });
  });
});
