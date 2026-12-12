import { describe, expect, it } from "vitest";
import { createAuditService } from "../src/app/audit-service.js";
import { recoverQa } from "../src/app/qa-recover.js";
import {
  ANSWER_SCHEMA_VERSION,
  type AnswerRecord,
  type ConversationRecord,
} from "../src/domain/answer.js";
import { createMiniStore } from "./support/mini-store.js";
import { makeQa, operator, readAnswer } from "./support/qa-harness.js";

const NOW = new Date("2026-01-01T01:00:00.000Z");

const answerSeed = (over: Partial<AnswerRecord>): AnswerRecord => ({
  id: "urn:infra-plane:answer:01900000-0000-7000-8000-000000000001",
  version: 2,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  schema: ANSWER_SCHEMA_VERSION,
  conversationId: "urn:infra-plane:conversation:01900000-0000-7000-8000-000000000001",
  turn: 1,
  actorKey: "operator:https://idp.test|op-1",
  actor: operator,
  question: "q",
  state: "answered",
  sources: { routed: [], timedOut: [], failed: [], optedIn: [] },
  handles: [],
  sentences: [
    {
      index: 0,
      text: "A [S1].",
      uncited: false,
      droppedMarkers: 0,
      heading: false,
      provenance: null,
      citations: [
        { handle: "S1", level1: "pass", level2: "n/a", level3: "checking", level3Reason: null },
        { handle: "S2", level1: "pass", level2: "n/a", level3: "supported", level3Reason: null },
      ],
    },
  ],
  cutOff: false,
  budgetSkipped: [],
  retracted: false,
  abstainReason: null,
  level3: "running",
  finishedAt: null,
  ...over,
});

describe("recoverQa", () => {
  it("fails a streaming answer and frees its conversation, which can then continue", async () => {
    const h = makeQa();
    const claim = await h.qa.claim(operator, { question: "backups nightly" });
    // The process "dies" here: the turn never runs. A restart sweeps.
    const audit = createAuditService(h.store, () => NOW);
    const out = await recoverQa({ store: h.store, clock: () => NOW, audit });
    expect(out).toEqual({ failed: 1, deadline: 0, invalid: 0 });
    expect(await readAnswer(h, claim.answer.id)).toMatchObject({
      state: "failed",
      level3: "finished",
      finishedAt: NOW.toISOString(),
    });
    const conv = await h.store.get<ConversationRecord>("conversation", claim.conversation.id);
    expect(conv?.runningAnswerId).toBeNull();
    const next = await h.qa.claim(operator, {
      question: "again",
      conversationId: claim.conversation.id,
    });
    expect(next.answer.turn).toBe(2);
    const entries = (await h.store.query("audit", {}, { limit: 10 })).items;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ tool: "qa.recover", actor: { kind: "system" } });
  });

  it("turns a stale level-3 run into deadline and open citations into not-verified", async () => {
    const store = createMiniStore();
    store.seed("answer", answerSeed({}));
    const out = await recoverQa({ store, clock: () => NOW });
    expect(out).toEqual({ failed: 0, deadline: 1, invalid: 0 });
    const rec = await store.get<AnswerRecord>("answer", answerSeed({}).id);
    expect(rec).toMatchObject({ level3: "deadline", state: "answered", version: 3 });
    expect(rec?.sentences[0]?.citations.map((c) => c.level3)).toEqual([
      "not-verified",
      "supported",
    ]);
    expect(rec?.sentences[0]?.citations.map((c) => c.level3Reason)).toEqual(["interrupted", null]);
  });

  it("settles a level-3 run created one second before the sweep, whatever its age", async () => {
    const store = createMiniStore();
    store.seed("answer", answerSeed({ createdAt: new Date(NOW.getTime() - 1_000) }));
    const out = await recoverQa({ store, clock: () => NOW });
    expect(out).toEqual({ failed: 0, deadline: 1, invalid: 0 });
    const rec = await store.get<AnswerRecord>("answer", answerSeed({}).id);
    expect(rec).toMatchObject({ level3: "deadline" });
    expect(rec?.sentences[0]?.citations.map((c) => c.level3Reason)).toEqual(["interrupted", null]);
  });

  it("settles the checking citations of a streaming answer it fails", async () => {
    const store = createMiniStore();
    store.seed("answer", answerSeed({ state: "streaming" }));
    const out = await recoverQa({ store, clock: () => NOW });
    expect(out).toEqual({ failed: 1, deadline: 0, invalid: 0 });
    const rec = await store.get<AnswerRecord>("answer", answerSeed({}).id);
    expect(rec).toMatchObject({ state: "failed", level3: "finished" });
    expect(rec?.sentences[0]?.citations.map((c) => c.level3)).toEqual([
      "not-verified",
      "supported",
    ]);
    expect(rec?.sentences[0]?.citations.map((c) => c.level3Reason)).toEqual(["interrupted", null]);
  });

  it("is a no-op the second time and leaves finished answers alone", async () => {
    const store = createMiniStore();
    store.seed("answer", answerSeed({ level3: "finished", finishedAt: NOW.toISOString() }));
    store.seed(
      "answer",
      answerSeed({ id: "urn:infra-plane:answer:01900000-0000-7000-8000-000000000002" }),
    );
    expect(await recoverQa({ store, clock: () => NOW })).toEqual({
      failed: 0,
      deadline: 1,
      invalid: 0,
    });
    expect(await recoverQa({ store, clock: () => NOW })).toEqual({
      failed: 0,
      deadline: 0,
      invalid: 0,
    });
  });
});
