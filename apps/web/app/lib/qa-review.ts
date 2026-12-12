// Browser-side client for conversation review (spec 007 US4, contracts/qa-surfaces.md).
// GET /api/qa/conversations lists; GET /api/qa/conversations/:id returns the turns in order with
// every citation's final state. A turn that was retracted or abstained arrives with no sentences.
import {
  type AnswerView,
  type ConversationPage,
  type ConversationSummary,
  type ConversationView,
  conversationPageSchema,
  conversationViewSchema,
} from "@infra-plane/contracts";
import { request } from "./api";
import type { TurnState } from "./qa-turn";

export type { AnswerView, ConversationSummary, ConversationView };

export function listConversations(cursor?: string | null): Promise<ConversationPage> {
  const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return request(`/api/qa/conversations${q}`, null, conversationPageSchema);
}

export function getConversation(conversationId: string): Promise<ConversationView> {
  return request(
    `/api/qa/conversations/${encodeURIComponent(conversationId)}`,
    null,
    conversationViewSchema,
  );
}

/** A stored answer needs no more refreshing: closed, level 3 settled, no chip still checking. */
export function isFinal(a: AnswerView): boolean {
  return (
    a.state !== "streaming" &&
    (a.level3 === "finished" || a.level3 === "deadline") &&
    !a.sentences.some((s) => s.citations.some((c) => c.level3 === "checking"))
  );
}

/** Key prefix of a turn that came from the server, not from a stream in this page session. */
export const PAST_KEY = "past-";

/** A stored answer as the page's turn state. Citations keep their final level-3 results. */
export function turnFromAnswer(a: AnswerView): TurnState {
  return {
    key: `${PAST_KEY}${a.answerId}`,
    question: a.question,
    answerId: a.answerId,
    turn: a.turn,
    searched: a.sources.searched,
    timedOut: a.sources.timedOut,
    failed: a.sources.failed,
    ...(a.sources.optedIn && a.sources.optedIn.length > 0 ? { optedIn: a.sources.optedIn } : {}),
    sentences: a.sentences,
    abstain: a.abstain,
    retracted: 0,
    error:
      a.state === "model-unavailable"
        ? { code: "model-unavailable", message: "" }
        : a.state === "failed"
          ? { code: "internal", message: "" }
          : null,
    cutOff: a.cutOff === true,
    // A turn still streaming on the server has no stream here; it shows as it was stored.
    status: a.state === "streaming" ? "streaming" : "done",
    level3: a.level3,
    ...(a.toolCalls && a.toolCalls.length > 0 ? { toolCalls: a.toolCalls } : {}),
    ...(a.displays && a.displays.length > 0 ? { displays: a.displays } : {}),
    ...(a.confirmation ? { confirmation: a.confirmation } : {}),
    ...(a.profileId ? { profileId: a.profileId } : {}),
  };
}
