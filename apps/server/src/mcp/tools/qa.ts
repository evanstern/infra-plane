// Cited Q&A tool for agents (TASK-13 T034): ask_question. It waits for the answer to finish and
// pass levels 1 and 2, then returns; level 3 keeps running in the background, so every citation
// reads `checking` here. The call is audited with its arguments, question text included, and the
// succeeded entry names the answer record.
import { askRequestSchema, listConversationsQuerySchema } from "@infra-plane/contracts";
import { citationView, isQaError, type QaEvent } from "@infra-plane/core";
import { z } from "zod";
import type { AppServices } from "../../env.js";
import { type AuditedToolHost, refusalOf, registerAuditedTool } from "../server.js";

export const registerQaTools = (host: AuditedToolHost, services: AppServices): void => {
  registerAuditedTool(
    host,
    "ask_question",
    {
      description:
        "Asks a question in plain language. Answers from the knowledge sources and live state with " +
        "[Sn] citation markers, or abstains. Pass conversationId to continue a conversation you " +
        "started. Level-3 verdicts are `checking` here and finish later (see the stored answer).",
      inputSchema: askRequestSchema.extend({
        question: askRequestSchema.shape.question.describe("The question, 1 to 2000 characters."),
        conversationId: askRequestSchema.shape.conversationId.describe(
          "Continue this conversation.",
        ),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      target: (a) =>
        typeof a.conversationId === "string" ? { conversationId: a.conversationId } : null,
      resultTarget: (r) => ({
        answerId: r.answerId as string,
        conversationId: r.conversationId as string,
      }),
    },
    async (args, caller) => {
      const { qaService } = services;
      let claim: Awaited<ReturnType<typeof qaService.claim>>;
      try {
        claim = await qaService.claim(caller.actor, {
          question: args.question,
          conversationId: args.conversationId ?? null,
        });
      } catch (err) {
        if (isQaError(err)) throw refusalOf(err);
        throw err;
      }
      const events: QaEvent[] = [];
      const { answer } = await qaService.run(claim, (e) => events.push(e));
      const abstain = events.find((e) => e.type === "abstain");
      const error = events.find((e) => e.type === "error");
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
        sources: {
          searched: answer.sources.routed,
          timedOut: answer.sources.timedOut,
          failed: answer.sources.failed,
        },
      };
    },
  );

  const refuse = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      if (isQaError(err)) throw refusalOf(err);
      throw err;
    }
  };
  const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };

  registerAuditedTool(
    host,
    "get_answer",
    {
      description:
        "Reads one stored answer you asked: sentences with [Sn] markers, each citation with its " +
        "final level-3 result, sources searched and timed out. A retracted or abstained turn " +
        "returns its abstention and no sentences.",
      inputSchema: z.object({ answerId: z.string().describe("The answer id.") }),
      annotations: readOnly,
      target: (a) => ({ answerId: a.answerId }),
    },
    async (args, caller) =>
      refuse(async () => ({ ...(await services.qaReview.getAnswer(caller.actor, args.answerId)) })),
  );

  registerAuditedTool(
    host,
    "get_answer_freshness",
    {
      description:
        "Reads the freshness of each cited reference of one answer you asked: fresh, stale " +
        "(with the cited and current versions), unknown, or as-of for live state.",
      inputSchema: z.object({ answerId: z.string().describe("The answer id.") }),
      annotations: readOnly,
      target: (a) => ({ answerId: a.answerId }),
    },
    async (args, caller) =>
      refuse(async () => ({
        items: await services.qaService.freshness(caller.actor, args.answerId),
      })),
  );

  registerAuditedTool(
    host,
    "list_conversations",
    {
      description:
        "Lists the conversations your key started, newest first: first question, turn count, " +
        "last turn time. Pass the returned nextCursor to read the next page.",
      inputSchema: listConversationsQuerySchema.extend({
        cursor: listConversationsQuerySchema.shape.cursor.describe("Cursor of the next page."),
      }),
      annotations: readOnly,
    },
    async (args, caller) =>
      refuse(async () => ({
        ...(await services.qaReview.listConversations(
          caller.actor,
          args.cursor !== undefined ? { cursor: args.cursor } : undefined,
        )),
      })),
  );

  registerAuditedTool(
    host,
    "get_conversation",
    {
      description:
        "Reads every turn of a conversation your key started, in order. Refused for another " +
        "actor's conversation.",
      inputSchema: z.object({ conversationId: z.string().describe("The conversation id.") }),
      annotations: readOnly,
      target: (a) => ({ conversationId: a.conversationId }),
    },
    async (args, caller) =>
      refuse(async () => ({
        ...(await services.qaReview.getConversation(caller.actor, args.conversationId)),
      })),
  );
};
