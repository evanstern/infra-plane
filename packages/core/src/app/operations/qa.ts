// Cited Q&A operations for agents (TASK-13 T034): ask_question, then the review operations
// get_answer, get_answer_freshness, list_conversations and get_conversation. ask_question waits
// for the answer to finish and pass levels 1 and 2, then returns; level 3 keeps running in the
// background, so every citation reads `checking` here. The call is audited with its arguments,
// question text included, and the succeeded entry names the answer record.
import { askRequestSchema, listConversationsQuerySchema } from "@infra-plane/contracts";
import { z } from "zod";
import { citationView, isQaError, type QaEvent } from "../qa.js";
import { defineOperation } from "./registry.js";
import { refusalOf } from "./types.js";

const refuse = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (err) {
    if (isQaError(err)) throw refusalOf(err);
    throw err;
  }
};
const READ_ONLY = { readOnly: true, destructive: false, idempotent: true } as const;

export const askQuestion = defineOperation({
  id: "ask_question",
  description:
    "Asks a question in plain language. Answers from the knowledge sources and live state with " +
    "[Sn] citation markers, or abstains. Pass conversationId to continue a conversation you " +
    "started. Level-3 verdicts are `checking` here and finish later (see the stored answer).",
  input: askRequestSchema.extend({
    question: askRequestSchema.shape.question.describe("The question, 1 to 2000 characters."),
    conversationId: askRequestSchema.shape.conversationId.describe("Continue this conversation."),
  }),
  effect: "read",
  hints: { readOnly: false, destructive: false, idempotent: false },
  audit: {
    target: (a) =>
      typeof a.conversationId === "string" ? { conversationId: a.conversationId } : null,
    resultTarget: (r) => ({
      answerId: r.answerId as string,
      conversationId: r.conversationId as string,
    }),
  },
  run: async ({ services, actor }, args) => {
    const { qaService } = services;
    let claim: Awaited<ReturnType<typeof qaService.claim>>;
    try {
      claim = await qaService.claim(actor, {
        question: args.question,
        conversationId: args.conversationId ?? null,
      });
    } catch (err) {
      if (isQaError(err)) throw refusalOf(err);
      throw err;
    }
    const events: QaEvent[] = [];
    const { answer } = await qaService.run(claim, (e) => events.push(e), {
      surface: "mcp",
    });
    const abstain = events.find((e) => e.type === "abstain");
    const error = events.find((e) => e.type === "error");
    const displays = events.flatMap((e) => (e.type === "display" ? [e.data] : []));
    const handles = new Map(answer.handles.map((h) => [h.handle, h]));
    const seen = new Set<string>();
    const citations = answer.retracted
      ? []
      : answer.sentences.flatMap((s) =>
          s.citations.flatMap((c) => {
            const h = handles.get(c.handle);
            if (!h || seen.has(c.handle)) return [];
            seen.add(c.handle);
            return [citationView(h, c)];
          }),
        );
    return {
      answerId: answer.id,
      conversationId: answer.conversationId,
      turn: answer.turn,
      state: answer.state,
      cutOff: answer.cutOff === true,
      // A retracted answer shows its abstention, never its sentences.
      answer: answer.state === "answered" ? answer.sentences.map((s) => s.text).join(" ") : null,
      sentences: answer.retracted
        ? []
        : answer.sentences.map((s) => ({
            index: s.index,
            text: s.text,
            uncited: s.uncited,
            heading: s.heading === true,
          })),
      citations,
      abstain:
        abstain?.type === "abstain"
          ? {
              reason: abstain.data.reason,
              searched: abstain.data.searched,
              retract: abstain.data.retract,
            }
          : null,
      error: error?.type === "error" ? error.data : null,
      // Blocks as their text fallbacks, only when the turn showed any (spec 039).
      ...(displays.length > 0
        ? {
            displays: displays.map((d) => ({
              kind: d.kind,
              handle: d.handle,
              caption: d.caption,
              text: d.fallbackText,
            })),
          }
        : {}),
      sources: {
        searched: answer.sources.routed,
        timedOut: answer.sources.timedOut,
        failed: answer.sources.failed,
      },
    };
  },
});

export const getAnswer = defineOperation({
  id: "get_answer",
  description:
    "Reads one stored answer you asked: sentences with [Sn] markers, each citation with its " +
    "final level-3 result, sources searched and timed out. A retracted or abstained turn " +
    "returns its abstention and no sentences.",
  input: z.object({ answerId: z.string().describe("The answer id.") }),
  effect: "read",
  hints: READ_ONLY,
  audit: { target: (a) => ({ answerId: a.answerId }) },
  run: async ({ services, actor }, args) =>
    refuse(async () => ({ ...(await services.qaReview.getAnswer(actor, args.answerId)) })),
});

export const getAnswerFreshness = defineOperation({
  id: "get_answer_freshness",
  description:
    "Reads the freshness of each cited reference of one answer you asked: fresh, stale " +
    "(with the cited and current versions), unknown, or as-of for live state.",
  input: z.object({ answerId: z.string().describe("The answer id.") }),
  effect: "read",
  hints: READ_ONLY,
  audit: { target: (a) => ({ answerId: a.answerId }) },
  run: async ({ services, actor }, args) =>
    refuse(async () => ({
      items: await services.qaService.freshness(actor, args.answerId),
    })),
});

export const listConversations = defineOperation({
  id: "list_conversations",
  description:
    "Lists the conversations your key started, newest first: first question, turn count, " +
    "last turn time. Pass the returned nextCursor to read the next page.",
  input: listConversationsQuerySchema.extend({
    cursor: listConversationsQuerySchema.shape.cursor.describe("Cursor of the next page."),
  }),
  effect: "read",
  hints: READ_ONLY,
  run: async ({ services, actor }, args) =>
    refuse(async () => ({
      ...(await services.qaReview.listConversations(
        actor,
        args.cursor !== undefined ? { cursor: args.cursor } : undefined,
      )),
    })),
});

export const getConversation = defineOperation({
  id: "get_conversation",
  description:
    "Reads every turn of a conversation your key started, in order. Refused for another " +
    "actor's conversation.",
  input: z.object({ conversationId: z.string().describe("The conversation id.") }),
  effect: "read",
  hints: READ_ONLY,
  audit: { target: (a) => ({ conversationId: a.conversationId }) },
  run: async ({ services, actor }, args) =>
    refuse(async () => ({
      ...(await services.qaReview.getConversation(actor, args.conversationId)),
    })),
});
