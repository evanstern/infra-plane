// Cited Q&A tool for agents (TASK-13 T034): ask_question. It waits for the answer to finish and
// pass levels 1 and 2, then returns; level 3 keeps running in the background, so every citation
// reads `checking` here. The call is audited with its arguments, question text included, and the
// succeeded entry names the answer record.
import { isQaError, type QaEvent } from "@infra-plane/core";
import { z } from "zod";
import type { AppServices } from "../../env.js";
import { type AuditedToolHost, registerAuditedTool, ToolRefusal } from "../server.js";

export const registerQaTools = (host: AuditedToolHost, services: AppServices): void => {
  registerAuditedTool(
    host,
    "ask_question",
    {
      description:
        "Asks a question in plain language. Answers from the knowledge sources and live state with " +
        "[Sn] citation markers, or abstains. Pass conversationId to continue a conversation you " +
        "started. Level-3 verdicts are `checking` here and finish later (see the stored answer).",
      inputSchema: z.object({
        question: z.string().describe("The question, 1 to 2000 characters."),
        conversationId: z.string().optional().describe("Continue this conversation."),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      target: (a) => (a.conversationId !== undefined ? { conversationId: a.conversationId } : null),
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
        if (isQaError(err)) throw new ToolRefusal(`${err.code}: ${err.message}`);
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
              return [
                {
                  handle: c.handle,
                  source: h.source,
                  title: h.title,
                  snippet: (h.chunkText ?? "").slice(0, 300),
                  ref: h.ref,
                  updatedAt: h.updatedAt,
                  kind: h.kind,
                  level1: c.level1,
                  level2: c.level2,
                  level3: c.level3,
                },
              ];
            }),
          );
      return {
        answerId: answer.id,
        conversationId: answer.conversationId,
        turn: answer.turn,
        state: answer.state,
        // A retracted answer shows its abstention, never its sentences.
        answer: answer.state === "answered" ? answer.sentences.map((s) => s.text).join(" ") : null,
        sentences: answer.retracted
          ? []
          : answer.sentences.map((s) => ({ index: s.index, text: s.text, uncited: s.uncited })),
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
};
