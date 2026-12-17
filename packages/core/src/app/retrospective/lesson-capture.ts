// Opening the lesson capture review from a retrospective proposal (spec 182 D4, ADR-0051).
// Accepting a `lesson-draft` never writes the lesson. It gives the operator a conversation stub
// holding one answer, and puts the draft on that answer as the usual pending confirmation (the
// same `QaCapture.submit` the Capture menu uses). The operator edits and confirms it there; only
// that confirmation writes the lesson, and Undo works as for any lesson.

import type { AnswerRecord, ConversationRecord } from "../../domain/answer.js";
import { ANSWER_SCHEMA_VERSION } from "../../domain/answer.js";
import type { Actor } from "../../domain/audit.js";
import { actorKeyOf } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { QaCapture } from "../qa-capture.js";

export interface LessonDraftInput {
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  /** Audit seqs the lesson rests on; they become the lesson's sources. */
  readonly citations: readonly number[];
}

export interface RetroLessonCapture {
  /** True when lessons can be captured here (a writable knowledge store is configured). */
  available(): boolean;
  /** Opens the review prefilled; returns the conversation to open (`/ask/<id>`). */
  open(
    actor: Actor,
    draft: LessonDraftInput,
  ): Promise<{ readonly conversationId: string; readonly answerId: string }>;
}

export const LESSON_STUB_QUESTION = "Lesson proposed by the weekly retrospective";

export const createLessonCapture = (opts: {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly capture: () => Pick<QaCapture, "submit">;
  readonly available: () => boolean;
}): RetroLessonCapture => ({
  available: opts.available,

  async open(actor, draft) {
    const now = opts.clock();
    const iso = now.toISOString();
    const conversationId = newId("conversation");
    const answerId = newId("answer");
    const actorKey = actorKeyOf(actor);
    const conversation: ConversationRecord = {
      id: conversationId,
      version: 1,
      createdAt: now,
      actorKey,
      actor,
      lastTurn: 1,
      lastHandle: 0,
      runningAnswerId: null,
      firstQuestion: LESSON_STUB_QUESTION,
      lastTurnAt: iso,
    };
    const answer: AnswerRecord = {
      id: answerId,
      version: 1,
      createdAt: now,
      schema: ANSWER_SCHEMA_VERSION,
      conversationId,
      turn: 1,
      actorKey,
      actor,
      question: LESSON_STUB_QUESTION,
      state: "answered",
      sources: { routed: [], timedOut: [], failed: [] },
      handles: [],
      sentences: [],
      retracted: false,
      abstainReason: null,
      level3: "finished",
      finishedAt: iso,
      cutOff: false,
      budgetSkipped: [],
    };
    await opts.store.put("conversation", conversation);
    await opts.store.put("answer", answer);
    await opts.capture().submit(actor, conversationId, {
      answerId,
      draft: {
        kind: "lesson",
        title: draft.title,
        body: draft.body,
        tags: [...draft.tags],
        sources: draft.citations.map((seq) => ({ ref: `audit:${seq}`, title: `Audit row ${seq}` })),
      },
    });
    return { conversationId, answerId };
  },
});
