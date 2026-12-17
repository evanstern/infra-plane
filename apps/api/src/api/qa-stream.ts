// The Q&A answer stream's wire format (spec 028, ADR-0018): the core's domain events become chunks
// of the AI SDK UI message stream protocol v1. The mapping is in specs/028-qa-ui-message-stream
// (FR-002). Only `start`, `data-sources`, `data-sentence`, `data-abstain`, `data-tool`, `data-display`, `data-ui-intent`, `error` and `finish`
// are sent: sentences are the unit and citations ride the data parts, so no text chunk (FR-003).
//
// The emitter is pure apart from its memory of the sentences it sent: no I/O, no timers, and no
// AI SDK import. The route writes what it returns.
import { formatStreamError, type QaStreamChunk, type SentenceView } from "@infra-plane/contracts";
import type { QaEvent } from "@infra-plane/core";

/** The response header that names the protocol to AI SDK clients. */
export const UI_MESSAGE_STREAM_HEADER = "x-vercel-ai-ui-message-stream";
export const UI_MESSAGE_STREAM_VERSION = "v1";
/** The last frame of the stream, after the finish chunk. */
export const STREAM_DONE_FRAME = "[DONE]";

export interface QaStreamEmitter {
  /** Chunks to write for one core event, in order. */
  chunksFor(event: QaEvent): QaStreamChunk[];
  /** The closing chunk. */
  finish(cutOff: boolean): QaStreamChunk;
}

/** One emitter per turn. */
export const createQaStreamEmitter = (): QaStreamEmitter => {
  // The sentence views sent so far, by index, with every verdict applied.
  const sent = new Map<number, SentenceView>();
  let retracted = false;

  const sentenceChunk = (view: SentenceView): QaStreamChunk => ({
    type: "data-sentence",
    id: `s${view.index}`,
    data: view,
  });
  const finish = (cutOff: boolean): QaStreamChunk => ({
    type: "finish",
    messageMetadata: { cutOff },
  });

  return {
    finish,
    chunksFor(event) {
      switch (event.type) {
        case "turn":
          return [
            {
              type: "start",
              messageId: event.data.answerId,
              messageMetadata: { conversationId: event.data.conversationId, turn: event.data.turn },
            },
          ];
        case "sources":
          return [{ type: "data-sources", id: "sources", data: event.data }];
        case "sentence":
          sent.set(event.data.index, event.data);
          return [sentenceChunk(event.data)];
        case "abstain":
          if (event.data.retract) retracted = true;
          return [{ type: "data-abstain", id: "abstain", data: event.data }];
        case "error":
          return [
            {
              type: "error",
              errorText: formatStreamError(event.data.code, event.data.message),
            },
          ];
        case "verdict": {
          // The turn was taken back, or the sentence was never sent: there is nothing to update.
          if (retracted) return [];
          const view = sent.get(event.data.sentenceIndex);
          if (!view?.citations.some((c) => c.handle === event.data.handle)) return [];
          const next: SentenceView = {
            ...view,
            citations: view.citations.map((c) =>
              c.handle === event.data.handle
                ? { ...c, level3: event.data.level3, level3Reason: event.data.reason }
                : c,
            ),
          };
          sent.set(next.index, next);
          return [sentenceChunk(next)];
        }
        case "tool":
          // The part id is the call id: a settled step replaces its running one (spec 038).
          return [{ type: "data-tool", id: event.data.callId, data: event.data }];
        case "display":
          // The part id is the display id: a block sent again replaces itself (spec 039).
          return [{ type: "data-display", id: event.data.id, data: event.data }];
        case "confirmation":
          // The part id is the confirmation id: a settled confirmation replaces its pending one.
          return [{ type: "data-confirmation", id: event.data.id, data: event.data }];
        case "ui-intent":
          // The part id is the call id; the browser applies it only if the view still declares it.
          return [{ type: "data-ui-intent", id: event.data.callId, data: event.data }];
        case "guard":
          // The turn was tainted by the guard (spec 173 D7): one part, shown as a note.
          return [{ type: "data-guard", id: "guard", data: event.data }];
        case "done":
          return [finish(event.data.cutOff)];
      }
    },
  };
};
