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
  AbstainReason,
  AnswerRecord,
  AnswerState,
  ConversationRecord,
  HandleEntry,
  Level3State,
} from "../domain/answer.js";
import { type Actor, actorKeyOf } from "../domain/audit.js";
import { parseId } from "../domain/ids.js";
import type { RecordStorePort } from "../ports/record-store.js";
import { assertMayRead, type CitationView, citationView, QaError } from "./qa.js";

export const CONVERSATION_PAGE_SIZE = 50;
const ANSWER_PAGE_SIZE = 100;

export interface ReviewSentence {
  readonly index: number;
  readonly text: string;
  readonly citations: CitationView[];
  readonly uncited: boolean;
  /** A section label that makes no claim (spec 016). */
  readonly heading: boolean;
}

export interface ConversationSummary {
  readonly conversationId: string;
  readonly actor: Actor;
  /** ISO time the first turn was claimed. */
  readonly started: string;
  readonly lastTurnAt: string;
  readonly turnCount: number;
  readonly firstQuestion: string;
  /** True while a turn streams. */
  readonly running: boolean;
}

export interface AnswerView {
  readonly answerId: string;
  readonly conversationId: string;
  readonly turn: number;
  readonly actor: Actor;
  readonly asked: string;
  readonly question: string;
  readonly state: AnswerState;
  readonly sources: {
    readonly searched: readonly string[];
    readonly timedOut: readonly string[];
    readonly failed: readonly string[];
  };
  /** Empty for a retracted or abstained turn. */
  readonly sentences: readonly ReviewSentence[];
  readonly retracted: boolean;
  /** Set when the turn abstained, early or late. */
  readonly abstain: {
    readonly reason: AbstainReason;
    readonly searched: readonly string[];
  } | null;
  readonly level3: Level3State;
  readonly finishedAt: string | null;
  /** True when the model stopped at the answer length limit (FR-033). */
  readonly cutOff: boolean;
}

export interface ConversationView extends ConversationSummary {
  readonly turns: readonly AnswerView[];
}

export interface ConversationPage {
  readonly items: readonly ConversationSummary[];
  readonly nextCursor: string | null;
}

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
  const sentences: ReviewSentence[] = hidden
    ? []
    : a.sentences.map((s) => ({
        index: s.index,
        text: s.text,
        uncited: s.uncited,
        heading: s.heading === true,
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
    // Records written before FR-033 have no flag.
    cutOff: a.cutOff === true,
  };
};

export const createQaReview = (store: RecordStorePort): QaReview => {
  const listConversations: QaReview["listConversations"] = async (actor, page = {}) => {
    if (actor.kind !== "operator" && actor.kind !== "agent") {
      throw new QaError("forbidden", "only an operator or an agent can review conversations");
    }
    const limit = Math.min(Math.max(page.limit ?? CONVERSATION_PAGE_SIZE, 1), 100);
    // An agent's list is filtered by the store on its key; the operator's list is unfiltered.
    const result = await store.query<ConversationRecord>(
      "conversation",
      actor.kind === "agent" ? { where: { actorKey: actorKeyOf(actor) } } : {},
      page.cursor === undefined ? { limit } : { limit, cursor: page.cursor },
    );
    return { items: result.items.map(summaryOf), nextCursor: result.nextCursor };
  };

  const getConversation: QaReview["getConversation"] = async (actor, conversationId) => {
    if (parseId(conversationId)?.type !== "conversation") {
      throw new QaError("not_found", "no such conversation");
    }
    const conversation = await store.get<ConversationRecord>("conversation", conversationId);
    if (!conversation) throw new QaError("not_found", "no such conversation");
    assertMayRead(actor, conversation.actorKey, "conversation");
    const answers: AnswerRecord[] = [];
    let cursor: string | undefined;
    do {
      const page = await store.query<AnswerRecord>(
        "answer",
        { where: { conversationId } },
        cursor === undefined ? { limit: ANSWER_PAGE_SIZE } : { limit: ANSWER_PAGE_SIZE, cursor },
      );
      answers.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    answers.sort((a, b) => a.turn - b.turn);
    return { ...summaryOf(conversation), turns: answers.map(answerView) };
  };

  const getAnswer: QaReview["getAnswer"] = async (actor, answerId) => {
    if (parseId(answerId)?.type !== "answer") throw new QaError("not_found", "no such answer");
    const answer = await store.get<AnswerRecord>("answer", answerId);
    if (!answer) throw new QaError("not_found", "no such answer");
    assertMayRead(actor, answer.actorKey, "answer");
    return answerView(answer);
  };

  return { listConversations, getConversation, getAnswer };
};
