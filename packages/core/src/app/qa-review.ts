// Review of past questions and answers (TASK-13 T048; spec US4, FR-027; data-model.md "Queries").
//
// Read-only views over the `conversation` and `answer` records.
//   operator  reads every conversation.
//   agent     reads only the conversations and answers its own key started.
//   any other actor is refused (403).
// A turn that is retracted or abstained shows its abstention, never its sentences: a retracted
// answer keeps the text the operator briefly saw in the record, and these views do not repeat it.
// A turn still `streaming` is shown as stored at that moment.
import type {
  AnswerView,
  ConversationPage,
  ConversationSummary,
  ConversationView,
  SentenceView,
} from "@infra-plane/contracts";
import type { AnswerRecord, ConversationRecord, HandleEntry } from "../domain/answer.js";
import { type Actor, actorKeyOf } from "../domain/audit.js";
import { parseId } from "../domain/ids.js";
import type { RecordStorePort } from "../ports/record-store.js";
import { confirmationView } from "./confirmation-view.js";
import { assertMayRead, citationView, QaError } from "./qa.js";
import { getAnswerRecord, pageAnswers } from "./qa-records.js";
import { stepViewOf } from "./tool-results.js";

export const CONVERSATION_PAGE_SIZE = 50;
const ANSWER_PAGE_SIZE = 100;

/** A sentence of a stored answer; the same view the stream's `sentence` event carries. */
export type ReviewSentence = SentenceView;
export type { AnswerView, ConversationPage, ConversationSummary, ConversationView };

export interface QaReview {
  listConversations(
    actor: Actor,
    page?: { readonly cursor?: string; readonly limit?: number },
  ): Promise<ConversationPage>;
  getConversation(actor: Actor, conversationId: string): Promise<ConversationView>;
  getAnswer(actor: Actor, answerId: string): Promise<AnswerView>;
}

const summaryOf = (c: ConversationRecord): ConversationSummary => ({
  conversationId: c.id,
  actor: c.actor,
  started: c.createdAt.toISOString(),
  lastTurnAt: c.lastTurnAt,
  turnCount: c.lastTurn,
  firstQuestion: c.firstQuestion,
  running: c.runningAnswerId !== null,
});

/** The final state of one answer record, with no retracted text. */
export const answerView = (a: AnswerRecord): AnswerView => {
  const hidden = a.retracted || a.state === "abstained";
  const handles = new Map<string, HandleEntry>(a.handles.map((h) => [h.handle, h]));
  const sentences: SentenceView[] = hidden
    ? []
    : a.sentences.map((s) => ({
        index: s.index,
        text: s.text,
        uncited: s.uncited,
        heading: s.heading,
        citations: s.citations.flatMap((c) => {
          const h = handles.get(c.handle);
          return h ? [citationView(h, c)] : [];
        }),
      }));
  return {
    answerId: a.id,
    conversationId: a.conversationId,
    turn: a.turn,
    actor: a.actor,
    asked: a.createdAt.toISOString(),
    question: a.question,
    state: a.state,
    sources: {
      searched: a.sources.routed,
      timedOut: a.sources.timedOut,
      failed: a.sources.failed,
    },
    sentences,
    retracted: a.retracted,
    abstain:
      hidden && a.abstainReason !== null
        ? { reason: a.abstainReason, searched: a.sources.routed }
        : null,
    level3: a.level3,
    finishedAt: a.finishedAt,
    cutOff: a.cutOff,
    // A retracted or abstained turn stores only the plan blocks of plans it created (spec 040).
    ...(a.displays && a.displays.length > 0 ? { displays: a.displays } : {}),
    ...(a.confirmation ? { confirmation: confirmationView(a.confirmation) } : {}),
    ...(a.profileId ? { profileId: a.profileId } : {}),
    ...(a.context ? { context: a.context } : {}),
    ...(a.toolCalls && a.toolCalls.length > 0 ? { toolCalls: a.toolCalls.map(stepViewOf) } : {}),
  };
};

export const createQaReview = (store: RecordStorePort): QaReview => {
  const listConversations: QaReview["listConversations"] = async (actor, page = {}) => {
    if (actor.kind !== "operator" && actor.kind !== "agent") {
      throw new QaError("forbidden", "only an operator or an agent can review conversations");
    }
    const limit = Math.min(Math.max(page.limit ?? CONVERSATION_PAGE_SIZE, 1), 100);
    // An agent's list is filtered by the store on its key. Eval conversations (spec 068) carry a
    // tag and never list; a conversation without one has no `tag` field, which `null` matches.
    const result = await store.query<ConversationRecord>(
      "conversation",
      {
        where: actor.kind === "agent" ? { actorKey: actorKeyOf(actor), tag: null } : { tag: null },
      },
      page.cursor === undefined ? { limit } : { limit, cursor: page.cursor },
    );
    return { items: result.items.map(summaryOf), nextCursor: result.nextCursor };
  };

  const getConversation: QaReview["getConversation"] = async (actor, conversationId) => {
    if (parseId(conversationId)?.type !== "conversation") {
      throw new QaError("not-found", "no such conversation");
    }
    const conversation = await store.get<ConversationRecord>("conversation", conversationId);
    if (!conversation) throw new QaError("not-found", "no such conversation");
    assertMayRead(actor, conversation.actorKey, "conversation");
    const answers = await pageAnswers(store, { conversationId }, { limit: ANSWER_PAGE_SIZE });
    answers.sort((a, b) => a.turn - b.turn);
    return { ...summaryOf(conversation), turns: answers.map(answerView) };
  };

  const getAnswer: QaReview["getAnswer"] = async (actor, answerId) => {
    if (parseId(answerId)?.type !== "answer") throw new QaError("not-found", "no such answer");
    const answer = await getAnswerRecord(store, answerId);
    if (!answer) throw new QaError("not-found", "no such answer");
    assertMayRead(actor, answer.actorKey, "answer");
    return answerView(answer);
  };

  return { listConversations, getConversation, getAnswer };
};
