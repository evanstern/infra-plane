// Spec 018 US2: answer records are parsed on read; recovery skips records that fail the schema.
import { describe, expect, it } from "vitest";
import { recoverQa } from "../src/app/qa-recover.js";
import { createQaReview } from "../src/app/qa-review.js";
import {
  ANSWER_SCHEMA_VERSION,
  type AnswerRecord,
  parseAnswerRecord,
} from "../src/domain/answer.js";
import { createMiniStore } from "./support/mini-store.js";
import { ask, makeQa, operator, readAnswer } from "./support/qa-harness.js";

const NOW = new Date("2026-01-01T01:00:00.000Z");
const ID = "urn:infra-plane:answer:01900000-0000-7000-8000-000000000001";
const CONV = "urn:infra-plane:conversation:01900000-0000-7000-8000-000000000001";

/** A record as written before `cutOff`, `heading` and `level3Reason` existed. */
const oldRecord = (over: Record<string, unknown> = {}) => ({
  id: ID,
  version: 2,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  schema: ANSWER_SCHEMA_VERSION,
  conversationId: CONV,
  turn: 1,
  actorKey: "operator:https://idp.test|op-1",
  actor: operator,
  question: "q",
  state: "answered",
  sources: { routed: [], timedOut: [], failed: [] },
  handles: [],
  sentences: [
    {
      index: 0,
      text: "A [S1].",
      uncited: false,
      droppedMarkers: 0,
      citations: [{ handle: "S1", level1: "pass", level2: "n/a", level3: "checking" }],
    },
  ],
  retracted: false,
  abstainReason: null,
  level3: "running",
  finishedAt: null,
  ...over,
});

describe("answer records parse on read (spec 018 US2)", () => {
  it("an old record reads with cutOff, heading and level3Reason defaults through review", async () => {
    const store = createMiniStore();
    store.seed("answer", oldRecord({ level3: "finished", finishedAt: NOW.toISOString() }));
    const view = await createQaReview(store).getAnswer(operator, ID);
    expect(view.cutOff).toBe(false);
    expect(view.sentences[0]?.heading).toBe(false);
    expect(view.sentences[0]?.citations).toEqual([]); // no handle entries, so no views
  });

  it("an old record gets the defaults in the stored copy once recovery rewrites it", async () => {
    const store = createMiniStore();
    store.seed("answer", oldRecord());
    expect(await recoverQa({ store, clock: () => NOW })).toEqual({
      failed: 0,
      deadline: 1,
      invalid: 0,
    });
    const rec = await store.get<AnswerRecord>("answer", ID);
    expect(rec?.cutOff).toBe(false);
    expect(rec?.sentences[0]?.heading).toBe(false);
    expect(rec?.sentences[0]?.citations[0]?.level3Reason).toBe("interrupted");
  });

  it("an old record reads through freshness", async () => {
    const h = makeQa();
    h.store.seed("answer", oldRecord());
    expect(await h.qa.freshness(operator, ID)).toEqual([]);
  });

  it("a record run() wrote equals its parse (the schema drops no field)", async () => {
    const h = makeQa({ answer: () => ["Backups run nightly [S1]. ", "## Heading\n"] });
    const { claim, level3 } = await ask(h, "when do backups run?");
    await level3;
    const stored = await readAnswer(h, claim.answer.id);
    expect(parseAnswerRecord(stored)).toEqual(stored);
  });

  it("a malformed record throws naming its id on every read", async () => {
    const h = makeQa();
    h.store.seed("answer", oldRecord({ state: "bogus" }));
    const msg = new RegExp(ID);
    await expect(createQaReview(h.store).getAnswer(operator, ID)).rejects.toThrow(msg);
    await expect(h.qa.freshness(operator, ID)).rejects.toThrow(msg);
    expect(() => parseAnswerRecord(oldRecord({ state: "bogus" }))).toThrow(msg);
  });

  it("a malformed record in a conversation throws naming its id", async () => {
    const h = makeQa();
    h.store.seed("answer", oldRecord({ state: "bogus" }));
    h.store.seed("conversation", {
      id: CONV,
      version: 1,
      createdAt: NOW,
      actorKey: "operator:https://idp.test|op-1",
      actor: operator,
      lastTurn: 1,
      lastHandle: 0,
      runningAnswerId: null,
      firstQuestion: "q",
      lastTurnAt: NOW.toISOString(),
    });
    await expect(createQaReview(h.store).getConversation(operator, CONV)).rejects.toThrow(
      new RegExp(ID),
    );
  });

  it("recovery skips and counts a malformed record and recovers the rest", async () => {
    const store = createMiniStore();
    const badId = "urn:infra-plane:answer:01900000-0000-7000-8000-000000000002";
    const goodId = "urn:infra-plane:answer:01900000-0000-7000-8000-000000000003";
    store.seed("answer", oldRecord({ id: badId, state: "streaming", turn: "x" }));
    store.seed("answer", oldRecord({ id: goodId, state: "streaming" }));
    const out = await recoverQa({ store, clock: () => NOW });
    expect(out.invalid).toBe(1);
    expect(out.failed).toBe(1);
    expect((await store.get<AnswerRecord>("answer", goodId))?.state).toBe("failed");
    expect((await store.get<AnswerRecord>("answer", badId))?.state).toBe("streaming");
  });
});
