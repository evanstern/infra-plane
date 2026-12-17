// Opening a capture review from a retrospective proposal (spec 182 D4, spec 183 D5, ADR-0051).
// The capture confirmation lives on an answer of a conversation the operator owns, so accepting
// gives the operator a conversation stub holding one answer and puts the draft on that answer as
// the usual pending confirmation (the same `QaCapture.submit` the Capture menu uses). Nothing is
// written or opened until the operator confirms it there.

import type { CaptureDraft } from "@infra-plane/contracts";
import type { AnswerRecord, ConversationRecord } from "../../domain/answer.js";
import { ANSWER_SCHEMA_VERSION } from "../../domain/answer.js";
import type { Actor } from "../../domain/audit.js";
import { actorKeyOf } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { QaCapture } from "../qa-capture.js";

export const openStubReview = async (
  opts: {
    readonly store: RecordStorePort;
    readonly clock: () => Date;
    readonly capture: () => Pick<QaCapture, "submit">;
  },
  actor: Actor,
  question: string,
  draft: CaptureDraft,
): Promise<{ readonly conversationId: string; readonly answerId: string }> => {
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
    firstQuestion: question,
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
    question,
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
  await opts.capture().submit(actor, conversationId, { answerId, draft });
  return { conversationId, answerId };
};
