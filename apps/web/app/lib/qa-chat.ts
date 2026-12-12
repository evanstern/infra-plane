// The Q&A page's chat state: one AI SDK `Chat` per conversation, kept in a module-level registry so
// a turn keeps streaming while the address moves from /ask to /ask/:id (spec 029, replaces the
// hand-written client of spec 007/028). Lives in the browser only: nothing here runs during server
// rendering, and no entry is created before a question is asked.
//
// The request is `POST /api/qa/turns` with `{ question, conversationId? }` and the CSRF header. A
// refusal before the stream (a non-2xx JSON envelope) becomes an `ApiError` in the transport's
// `fetch`, so `refusalText` keeps working, and the optimistic user message is taken back.
import { Chat } from "@ai-sdk/react";
import {
  type AssistTurnFields,
  parseStreamError,
  qaDataPartSchemas,
  qaMessageMetadataSchema,
} from "@infra-plane/contracts";
import { DefaultChatTransport, type UIMessageChunk } from "ai";
import { ApiError, readErrorEnvelope } from "./api";
import type { QaUIMessage } from "./qa-message";
import type { StreamError } from "./qa-turn";

export const QA_TURNS_PATH = "/api/qa/turns";

/** One conversation's chat, with what the page needs to know beyond the SDK's own state. */
export interface QaChatEntry {
  chat: Chat<QaUIMessage>;
  /** Null until the server claims the first turn of a new conversation. */
  conversationId: string | null;
  /** The `error` chunks the stream ended with, by assistant message id. */
  streamErrors: Map<string, StreamError>;
  /** Called with the conversation id when a `start` chunk arrives. */
  onClaim: ((conversationId: string) => void) | null;
}

/** Fetch for the transport: a refusal before the stream is the error envelope, thrown as ApiError. */
export async function qaFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init);
  if (!response.ok) {
    const { code, message } = await readErrorEnvelope(response);
    throw new ApiError(message ?? `Request failed (${response.status})`, response.status, code);
  }
  if (!response.body) throw new ApiError("The answer stream is unavailable", 502, null);
  return response;
}

/** The transport watches the chunks for the two things the SDK does not keep: claim and error. */
class QaChatTransport extends DefaultChatTransport<QaUIMessage> {
  constructor(private readonly onChunk: (chunk: UIMessageChunk) => void) {
    super({
      api: QA_TURNS_PATH,
      fetch: qaFetch,
      headers: { accept: "text/event-stream" },
      credentials: "same-origin",
      // The endpoint takes the new question and the conversation, not the SDK's message list.
      prepareSendMessagesRequest: ({ messages, headers, body }) => {
        const last = [...messages].reverse().find((m) => m.role === "user");
        const question = (last?.parts ?? []).map((p) => (p.type === "text" ? p.text : "")).join("");
        const extra = (body ?? {}) as {
          conversationId?: string;
          personalSources?: boolean;
        } & Partial<AssistTurnFields>;
        const { conversationId, profileId, context, leftOut, personalSources } = extra;
        return {
          body: {
            question,
            ...(conversationId ? { conversationId } : {}),
            // The view the question is asked on (spec 042); the Ask screen sends none.
            ...(profileId ? { profileId, context: context ?? {} } : {}),
            ...(profileId && leftOut ? { leftOut: true } : {}),
            // Personal sources (spec 071): sent only when the operator switched them on.
            ...(personalSources ? { personalSources: true } : {}),
          },
          headers,
        };
      },
    });
  }

  protected override processResponseStream(
    stream: ReadableStream<Uint8Array>,
  ): ReadableStream<UIMessageChunk> {
    return super.processResponseStream(stream).pipeThrough(
      new TransformStream<UIMessageChunk, UIMessageChunk>({
        transform: (chunk, controller) => {
          this.onChunk(chunk);
          controller.enqueue(chunk);
        },
      }),
    );
  }
}

export function createQaChat(conversationId: string | null): QaChatEntry {
  let messageId: string | null = null;
  const entry: QaChatEntry = {
    conversationId,
    streamErrors: new Map(),
    onClaim: null,
    chat: undefined as unknown as Chat<QaUIMessage>,
  };
  const transport = new QaChatTransport((chunk) => {
    if (chunk.type === "start") {
      messageId = chunk.messageId ?? null;
      const md = qaMessageMetadataSchema.safeParse(chunk.messageMetadata);
      if (md.success && md.data.conversationId) {
        entry.conversationId = md.data.conversationId;
        entry.onClaim?.(md.data.conversationId);
      }
    } else if (chunk.type === "error" && messageId) {
      entry.streamErrors.set(messageId, parseStreamError(chunk.errorText));
    }
  });
  entry.chat = new Chat<QaUIMessage>({
    transport,
    messageMetadataSchema: qaMessageMetadataSchema,
    dataPartSchemas: qaDataPartSchemas,
  });
  return entry;
}

const chats = new Map<string, QaChatEntry>();

/** The chat of a conversation asked about in this page session, if any. Never creates one. */
export function findChat(conversationId: string): QaChatEntry | undefined {
  return chats.get(conversationId);
}

/** Forgets every chat and aborts what still streams. For tests. */
export function resetChats(): void {
  for (const e of chats.values()) void e.chat.stop();
  chats.clear();
}

/**
 * Asks a question. Resolves with the entry once the server has claimed the turn (the `start`
 * chunk); the answer then keeps streaming into the chat. Rejects with an ApiError on a refusal,
 * such as `turn-limit` or `turn-running`, and with an Error when the stream ends before the turn is
 * claimed. A turn that was not claimed leaves no message in the chat.
 */
export function ask(
  question: string,
  conversationId: string | null,
  csrf: string | null,
  existing: QaChatEntry | null,
  view?: {
    profileId: AssistTurnFields["profileId"];
    context: Record<string, unknown>;
    leftOut: boolean;
  },
  /** Search the personal sources for this question (spec 071). Off unless true. */
  personalSources = false,
): Promise<QaChatEntry> {
  const entry =
    existing ??
    (conversationId ? findChat(conversationId) : undefined) ??
    createQaChat(conversationId);
  if (conversationId && !chats.has(conversationId)) chats.set(conversationId, entry);
  const { chat } = entry;
  if (chat.status === "submitted" || chat.status === "streaming") {
    return Promise.reject(
      new ApiError("A turn is still running in this conversation", 409, "turn-running"),
    );
  }
  const before = chat.messages.length;
  return new Promise<QaChatEntry>((resolve, reject) => {
    let claimed = false;
    entry.onClaim = (id) => {
      claimed = true;
      chats.set(id, entry);
      resolve(entry);
    };
    chat
      .sendMessage(
        { text: question },
        {
          headers: { "x-csrf-token": csrf ?? "" },
          body: {
            ...(entry.conversationId ? { conversationId: entry.conversationId } : {}),
            ...(view ?? {}),
            ...(personalSources ? { personalSources: true } : {}),
          },
        },
      )
      .catch((err: unknown) => {
        if (!claimed) reject(err);
      })
      .finally(() => {
        entry.onClaim = null;
        if (claimed) return;
        // Not claimed: refused, failed or ended early. Take the question and any partial answer back.
        const error = chat.error;
        chat.messages = chat.messages.slice(0, before);
        chat.clearError();
        reject(error ?? new Error("The stream ended before the server claimed the turn."));
      });
  });
}
