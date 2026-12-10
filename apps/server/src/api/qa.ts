// Cited Q&A over the UI surface (TASK-13 T033). Operator session only; mounted under /api, so the
// POST also passes the CSRF check.
//
// POST /api/qa/turns  { question, conversationId? }  → text/event-stream
//   Refusals are plain JSON before the stream starts: 400, 403, 404, 409 (QaError). The turn is
//   claimed and its answer record created first, so the `turn` event opens the stream. Events
//   follow contracts/qa-surfaces.md; the stream closes after `done`, once level 3 has ended.
//
// GET /api/qa/answers/:id/freshness → [{ handle, source, state, cited, current, versionBasis }]
//   Audited as `qa.freshness`. 404 for an unknown id.
//
// GET /api/qa/conversations?cursor= → { items, nextCursor }, newest first. Audited as
//   `qa.list_conversations`.
// GET /api/qa/conversations/:id → the conversation and its turns in order. `qa.get_conversation`.
//
// The question is audited once as `qa.ask`, with its text in the arguments (principle III), and the
// entry names the answer record. A client that disconnects does not stop the turn.
import type {
  ConversationPage,
  ConversationView,
  DeepReadonly,
  FreshnessEntry,
} from "@infra-plane/contracts";
import { QaError, type QaEvent } from "@infra-plane/core";
import { type Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { AppEnv } from "../env.js";
import { audited } from "./audited.js";
import { HEARTBEAT_MS } from "./sse.js";

const body = async (c: Context<AppEnv>): Promise<Record<string, unknown>> => {
  try {
    const b = (await c.req.json()) as unknown;
    return b !== null && typeof b === "object" && !Array.isArray(b)
      ? (b as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

export const qaRoutes = (): Hono<AppEnv> => {
  const r = new Hono<AppEnv>();

  r.post("/turns", async (c) => {
    const { qaService } = c.get("services");
    const b = await body(c);
    return audited(
      c,
      "qa.ask",
      { args: { question: b.question ?? null, conversationId: b.conversationId ?? null } },
      async (actor, produced) => {
        const { question, conversationId } = b;
        if (typeof question !== "string") {
          throw new QaError("bad-input", "question must be a string");
        }
        if (
          conversationId !== undefined &&
          conversationId !== null &&
          typeof conversationId !== "string"
        ) {
          throw new QaError("bad-input", "conversationId must be a string or null");
        }
        const claim = await qaService.claim(actor, {
          question,
          conversationId: conversationId ?? null,
        });
        produced.target = {
          answerId: claim.answer.id,
          conversationId: claim.conversation.id,
          turn: claim.answer.turn,
        };
        return streamSSE(c, async (stream) => {
          let open = true;
          stream.onAbort(() => {
            open = false;
          });
          // Writes are chained so events reach the client in order.
          let chain: Promise<unknown> = Promise.resolve();
          const send = (e: QaEvent): void => {
            chain = chain
              .then(() =>
                open ? stream.writeSSE({ event: e.type, data: JSON.stringify(e.data) }) : undefined,
              )
              .catch(() => {
                open = false;
              });
          };
          // A quiet stream (the judge can take 45 s) writes a comment so a proxy keeps it open.
          const heartbeat = setInterval(() => {
            chain = chain
              .then(() => (open ? stream.write(": heartbeat\n\n") : undefined))
              .catch(() => {
                open = false;
              });
          }, HEARTBEAT_MS);
          try {
            // The turn runs to its end whether or not the client stays.
            const result = await qaService.run(claim, send);
            await result.level3;
            send({
              type: "done",
              data: { answerId: claim.answer.id, cutOff: result.answer.cutOff === true },
            });
            await chain;
          } finally {
            clearInterval(heartbeat);
          }
        });
      },
    );
  });

  // The hover card calls this lazily, once per answer. Same visibility as review: an operator reads any answer.
  r.get("/answers/:id/freshness", (c) => {
    const { qaService } = c.get("services");
    const id = c.req.param("id");
    return audited(c, "qa.freshness", { target: { answerId: id } }, async (actor) =>
      c.json((await qaService.freshness(actor, id)) satisfies DeepReadonly<FreshnessEntry[]>),
    );
  });

  // Review (TASK-13 T049). Any operator reads every conversation. Retracted and abstained turns
  // come back as abstentions, never as the sentences they withdrew.
  r.get("/conversations", (c) => {
    const { qaReview } = c.get("services");
    const cursor = c.req.query("cursor");
    return audited(
      c,
      "qa.list_conversations",
      { args: { cursor: cursor ?? null } },
      async (actor) =>
        c.json(
          (await qaReview.listConversations(
            actor,
            cursor ? { cursor } : undefined,
          )) satisfies DeepReadonly<ConversationPage>,
        ),
    );
  });

  r.get("/conversations/:id", (c) => {
    const { qaReview } = c.get("services");
    const id = c.req.param("id");
    return audited(c, "qa.get_conversation", { target: { conversationId: id } }, async (actor) =>
      c.json((await qaReview.getConversation(actor, id)) satisfies DeepReadonly<ConversationView>),
    );
  });

  return r;
};
