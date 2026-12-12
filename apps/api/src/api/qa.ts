// Cited Q&A over the UI surface (TASK-13 T033). Operator session only; mounted under /api, so the
// POST also passes the CSRF check.
//
// POST /api/qa/turns  { question, conversationId?, profileId?, context?, leftOut? }  → text/event-stream
//   `profileId` names the view (spec 042); absent means `base`. `context` is ids only, checked
//   against the profile's strict schema (400 bad-input on an unknown key or profile).
//   Refusals are plain JSON before the stream starts: 400, 403, 404, 409 (QaError). The turn is
//   claimed and its answer record created first, so the `start` chunk opens the stream. The body
//   is the AI SDK UI message stream protocol v1 (spec 028, ADR-0018): SSE `data:` frames holding
//   one JSON chunk each, `data: [DONE]` last, and the header `x-vercel-ai-ui-message-stream: v1`.
//   The chunks are built by qa-stream.ts from the core's events and follow
//   contracts/qa-surfaces.md; the `finish` chunk is last, once level 3 has ended.
//
// GET /api/qa/answers/:id/freshness → [{ handle, source, state, cited, current, versionBasis }]
//   Audited as `qa.freshness`. 404 for an unknown id.
//
// GET /api/qa/conversations?cursor= → { items, nextCursor }, newest first. Audited as
//   `qa.list_conversations`.
// GET /api/qa/conversations/:id → the conversation and its turns in order. `qa.get_conversation`.
// POST /api/qa/answers/:id/confirmations/:cid/confirm { reason? } → ConfirmationView
// POST /api/qa/answers/:id/confirmations/:cid/cancel              → ConfirmationView
// POST /api/qa/answers/:id/confirmations/:cid/undo                → ConfirmationView
//   A record write the assistant asked for (spec 040). Operator session only; only the operator
//   who asked may settle it. Audited as `qa.confirm`, `qa.cancel_confirmation` and `qa.undo`;
//   QaError maps to its registry code (404, 403, 409 not-pending, 409 expired, 400).
//
// GET  /api/qa/capture                              → CaptureOptions (the kinds this deployment captures)
// POST /api/qa/conversations/:id/capture/draft  { kind, repo?, path?, base? } → CaptureDraft
// POST /api/qa/conversations/:id/capture        { answerId?, draft } → { answerId, confirmation }
//   Capture from a conversation (spec 072). The draft is the assistant's, for the operator to edit;
//   submit puts the edited draft on the answer as one pending confirmation, settled through the
//   confirmation endpoints above (the write itself is audited then). Audited as
//   `qa.capture_options`, `qa.capture_draft` and `qa.capture_submit`; only the operator who asked.
// POST /api/qa/answers/:id/research                 → { itemId, href }
//   Opens a research item in the inbox for an abstained answer (`inbox_open_research`).
//
// The question is audited once as `qa.ask`, with its text in the arguments (principle III), and the
// entry names the answer record. A client that disconnects does not stop the turn.
import {
  type ConfirmationView,
  type ConversationPage,
  type ConversationView,
  captureDraftRequestSchema,
  captureSubmitRequestSchema,
  confirmRequestSchema,
  type DeepReadonly,
  type FreshnessEntry,
  listConversationsQuerySchema,
  qaIdParamSchema,
  turnRequestSchema,
} from "@infra-plane/contracts";
import type { QaEvent } from "@infra-plane/core";
import { type Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { ApiEnv } from "../env.js";
import { audited } from "./audited.js";
import { asRecord, parseInput, readBody } from "./input.js";
import {
  createQaStreamEmitter,
  STREAM_DONE_FRAME,
  UI_MESSAGE_STREAM_HEADER,
  UI_MESSAGE_STREAM_VERSION,
} from "./qa-stream.js";
import { HEARTBEAT_MS } from "./sse.js";

export const qaRoutes = (): Hono<ApiEnv> => {
  const r = new Hono<ApiEnv>();

  r.post("/turns", async (c) => {
    const { qaService } = c.get("services");
    const raw = await readBody(c);
    const b = asRecord(raw);
    return audited(
      c,
      "qa.ask",
      {
        args: {
          question: b.question ?? null,
          conversationId: b.conversationId ?? null,
          profileId: b.profileId ?? null,
          context: b.context ?? null,
          leftOut: b.leftOut ?? null,
        },
      },
      async (actor, produced) => {
        const { question, conversationId, profileId, context, leftOut } = parseInput(
          turnRequestSchema,
          raw,
        );
        // A turn that names no view is asked on `base` (spec 042 AC #3).
        const claim = await qaService.claim(actor, {
          question,
          conversationId: conversationId ?? null,
          profileId: profileId ?? "base",
          context: context ?? {},
          leftOut: leftOut ?? false,
        });
        produced.target = {
          answerId: claim.answer.id,
          conversationId: claim.conversation.id,
          turn: claim.answer.turn,
        };
        c.header(UI_MESSAGE_STREAM_HEADER, UI_MESSAGE_STREAM_VERSION);
        return streamSSE(c, async (stream) => {
          const emitter = createQaStreamEmitter();
          let open = true;
          stream.onAbort(() => {
            open = false;
          });
          // Writes are chained so chunks reach the client in order. A frame has no event name.
          let chain: Promise<unknown> = Promise.resolve();
          const write = (data: string): void => {
            chain = chain
              .then(() => (open ? stream.writeSSE({ data }) : undefined))
              .catch(() => {
                open = false;
              });
          };
          const send = (e: QaEvent): void => {
            for (const chunk of emitter.chunksFor(e)) write(JSON.stringify(chunk));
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
            write(JSON.stringify(emitter.finish(result.answer.cutOff === true)));
            write(STREAM_DONE_FRAME);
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
    return audited(c, "qa.freshness", { target: { answerId: id } }, async (actor) => {
      parseInput(qaIdParamSchema, c.req.param());
      return c.json(
        (await qaService.freshness(actor, id)) satisfies DeepReadonly<FreshnessEntry[]>,
      );
    });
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
      async (actor) => {
        const query = parseInput(listConversationsQuerySchema, c.req.query());
        return c.json(
          (await qaReview.listConversations(
            actor,
            query.cursor ? { cursor: query.cursor } : undefined,
          )) satisfies DeepReadonly<ConversationPage>,
        );
      },
    );
  });

  r.get("/conversations/:id", (c) => {
    const { qaReview } = c.get("services");
    const id = c.req.param("id");
    return audited(c, "qa.get_conversation", { target: { conversationId: id } }, async (actor) => {
      parseInput(qaIdParamSchema, c.req.param());
      return c.json(
        (await qaReview.getConversation(actor, id)) satisfies DeepReadonly<ConversationView>,
      );
    });
  });

  // Record writes the assistant asked for. The operation itself is audited again by the core when
  // it runs, with the reason and the turn; this entry is the operator's click.
  const settle =
    (
      tool: "qa.confirm" | "qa.cancel_confirmation" | "qa.undo",
      run: (
        svc: ApiEnv["Variables"]["services"]["qaConfirmations"],
        actor: Parameters<Parameters<typeof audited>[3]>[0],
        answerId: string,
        cid: string,
        body: { reason?: string | undefined },
      ) => Promise<ConfirmationView>,
    ) =>
    async (c: Context<ApiEnv>) => {
      const answerId = c.req.param("id") as string;
      const cid = c.req.param("cid") as string;
      const raw = tool === "qa.confirm" ? await readBody(c) : undefined;
      return audited(
        c,
        tool,
        {
          target: { answerId, confirmationId: cid },
          ...(tool === "qa.confirm" ? { args: { reason: asRecord(raw).reason ?? null } } : {}),
        },
        async (actor) => {
          const body = tool === "qa.confirm" ? parseInput(confirmRequestSchema, raw) : {};
          const view = await run(c.get("services").qaConfirmations, actor, answerId, cid, body);
          return c.json(view satisfies DeepReadonly<ConfirmationView>);
        },
      );
    };
  r.post(
    "/answers/:id/confirmations/:cid/confirm",
    settle("qa.confirm", (svc, actor, id, cid, body) =>
      svc.confirm(actor, id, cid, body.reason === undefined ? {} : { reason: body.reason }),
    ),
  );
  r.post(
    "/answers/:id/confirmations/:cid/cancel",
    settle("qa.cancel_confirmation", (svc, actor, id, cid) => svc.cancel(actor, id, cid)),
  );
  r.post(
    "/answers/:id/confirmations/:cid/undo",
    settle("qa.undo", (svc, actor, id, cid) => svc.undo(actor, id, cid)),
  );

  // Capture from a conversation (spec 072).
  r.get("/capture", (c) =>
    audited(c, "qa.capture_options", {}, async (actor) =>
      c.json(c.get("services").qaCapture.options(actor)),
    ),
  );

  r.post("/conversations/:id/capture/draft", async (c) => {
    const id = c.req.param("id");
    const raw = await readBody(c);
    const sent = asRecord(raw);
    return audited(
      c,
      "qa.capture_draft",
      {
        target: { conversationId: id },
        args: { kind: sent.kind ?? null, repo: sent.repo ?? null, path: sent.path ?? null },
      },
      async (actor) => {
        parseInput(qaIdParamSchema, c.req.param());
        const request = parseInput(captureDraftRequestSchema, raw);
        return c.json(await c.get("services").qaCapture.draft(actor, id, request));
      },
    );
  });

  r.post("/conversations/:id/capture", async (c) => {
    const id = c.req.param("id");
    const raw = await readBody(c);
    const sent = asRecord(raw);
    const kind = asRecord(sent.draft).kind;
    return audited(
      c,
      "qa.capture_submit",
      {
        target: { conversationId: id },
        args: { answerId: sent.answerId ?? null, kind: kind ?? null },
      },
      async (actor, produced) => {
        parseInput(qaIdParamSchema, c.req.param());
        const body = parseInput(captureSubmitRequestSchema, raw);
        const out = await c.get("services").qaCapture.submit(actor, id, body);
        produced.target = {
          conversationId: id,
          answerId: out.answerId,
          confirmationId: out.confirmation.id,
        };
        return c.json(out);
      },
    );
  });

  r.post("/answers/:id/research", (c) => {
    const id = c.req.param("id");
    return audited(c, "qa.open_research", { target: { answerId: id } }, async (actor) => {
      parseInput(qaIdParamSchema, c.req.param());
      return c.json(await c.get("services").qaCapture.openResearch(actor, id));
    });
  });

  return r;
};
