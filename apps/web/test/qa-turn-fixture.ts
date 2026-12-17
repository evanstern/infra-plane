// Builds a turn view the way the chat would: the steps of a turn (the same `[name, data]` pairs
// `wireFrames` writes as stream frames) become an assistant message, and the message becomes a turn
// through the real mapping. For tests of the view; the stream itself goes through the SDK.
// biome-ignore-all lint/suspicious/noExplicitAny: fixtures carry loosely typed step data
import type { QaUIMessage } from "../app/lib/qa-message";
import { type StreamError, type TurnState, turnFromMessage } from "../app/lib/qa-turn";
import type { Step } from "./qa-wire";

/** The assistant message a turn's steps build, parts in arrival order, a sentence replaced in place. */
export function messageFromSteps(steps: Step[]): {
  message: QaUIMessage;
  streamError: StreamError | null;
} {
  const message: QaUIMessage = { id: "a1", role: "assistant", parts: [], metadata: {} };
  let streamError: StreamError | null = null;
  const sentencePart = (index: number) =>
    message.parts.find((p) => p.type === "data-sentence" && p.id === `s${index}`);
  for (const [name, d] of steps) {
    switch (name) {
      case "turn":
        message.id = d.answerId;
        message.metadata = { ...message.metadata, conversationId: d.conversationId, turn: d.turn };
        break;
      case "sources":
        message.parts.push({ type: "data-sources", id: "sources", data: d });
        break;
      case "sentence": {
        const part = sentencePart(d.index);
        if (part && part.type === "data-sentence") part.data = d;
        else message.parts.push({ type: "data-sentence", id: `s${d.index}`, data: d });
        break;
      }
      case "verdict": {
        const part = sentencePart(d.sentenceIndex);
        if (part && part.type === "data-sentence") {
          part.data = {
            ...part.data,
            citations: part.data.citations.map((c) =>
              c.handle === d.handle
                ? { ...c, level3: d.level3, level3Reason: d.reason ?? null }
                : c,
            ),
          };
        }
        break;
      }
      case "tool": {
        const part = message.parts.find((p) => p.type === "data-tool" && p.id === d.callId);
        if (part && part.type === "data-tool") part.data = d;
        else message.parts.push({ type: "data-tool", id: d.callId, data: d });
        break;
      }
      case "display": {
        const part = message.parts.find((p) => p.type === "data-display" && p.id === d.id);
        if (part && part.type === "data-display") part.data = d;
        else message.parts.push({ type: "data-display", id: d.id, data: d });
        break;
      }
      case "confirmation": {
        const part = message.parts.find((p) => p.type === "data-confirmation" && p.id === d.id);
        if (part && part.type === "data-confirmation") part.data = d;
        else message.parts.push({ type: "data-confirmation", id: d.id, data: d });
        break;
      }
      case "guard":
        message.parts.push({ type: "data-guard", id: "guard", data: d });
        break;
      case "abstain":
        message.parts.push({ type: "data-abstain", id: "abstain", data: d });
        break;
      case "error":
        streamError = { code: d.code, message: d.message };
        break;
      case "done":
        message.metadata = { ...message.metadata, cutOff: d.cutOff === true };
        break;
    }
  }
  return { message, streamError };
}

/** The turn the steps make. `live` false: the stream ended, whether it finished or not. */
export function turnOf(steps: Step[], opts: { question?: string; live?: boolean } = {}): TurnState {
  const { message, streamError } = messageFromSteps(steps);
  return turnFromMessage("k", opts.question ?? "Q?", message, {
    streamError,
    live: opts.live ?? true,
  });
}

// A turn built step by step, for the view tests: `applyEvent` adds one step and the turn is read
// again from the whole message. The old reducer's event names are the step names.
const stepsOf = new WeakMap<TurnState, Step[]>();
const remember = (steps: Step[], opts?: { question?: string; live?: boolean }): TurnState => {
  const t = turnOf(steps, opts);
  stepsOf.set(t, steps);
  return t;
};

export function newTurn(_key: string, question: string): TurnState {
  return remember([], { question });
}

export function applyEvent(turn: TurnState, e: { type: string; data: unknown }): TurnState {
  const steps = [...(stepsOf.get(turn) ?? []), [e.type, e.data] as Step];
  return remember(steps, { question: turn.question });
}
