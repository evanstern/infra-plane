// Shared by the Q&A surface tests: fake model and sources wired as QaPorts, the answer-stream readers and a
// poll for the background judge.
import type { QaStreamChunk, SentenceView } from "@infra-plane/contracts";
import type { AnswerRecord } from "@infra-plane/core";
import { createFakeLlm, type FakeLlm, type FakeLlmOptions } from "@infra-plane/llm-fake";
import { createFakeSource, type FakeSource } from "@infra-plane/source-fake";
import type { QaPorts } from "../src/qa-wiring.js";
import type { Harness } from "./harness.js";

export interface QaFixture {
  readonly qa: QaPorts;
  readonly llm: FakeLlm;
  readonly docs: FakeSource;
  readonly live: FakeSource;
}

export const qaFixture = (
  llm: FakeLlmOptions = {},
  over: Partial<Pick<QaPorts, "maxTurns" | "llm">> = {},
): QaFixture => {
  const fake = createFakeLlm({
    answers: [
      {
        match: /restores/,
        deltas: [
          "Restores take ten minutes ",
          "[S1]. ",
          'The runbook says "ten minutes to complete" [S1].',
        ],
      },
    ],
    ...llm,
  });
  const docs = createFakeSource({
    name: "docs",
    items: [
      {
        id: "runbook",
        title: "Restore runbook",
        content: "Restores take ten minutes to complete.",
      },
    ],
  });
  const live = createFakeSource({ name: "hypervisor", kind: "live", items: [] });
  return {
    llm: fake,
    docs,
    live,
    qa: {
      llm: "llm" in over ? (over.llm ?? null) : fake,
      sources: [docs, live],
      sourceDeadlineMs: 500,
      maxTurns: over.maxTurns ?? 10,
      judgeMaxTokens: 256,
      probes: {},
    },
  };
};

const DONE_FRAME = "[DONE]";

/**
 * The answer stream is the AI SDK UI message stream (spec 028): SSE frames with no event name,
 * one JSON chunk per `data:` line, and `data: [DONE]` last. This reads a body into its chunks.
 * It fails on a frame that is neither a comment nor one whole `data:` line, so a split or
 * malformed frame is caught wherever a test reads the stream. A body cut off in the middle of
 * a frame is the caller's concern: pass whole frames.
 */
export const parseChunks = (text: string): QaStreamChunk[] =>
  text
    .split("\n\n")
    .map((block) => block.trim())
    .filter((block) => block !== "" && !block.startsWith(":"))
    .filter((block) => {
      if (!/^data: .*$/.test(block) || block.includes("\n")) {
        throw new Error(`not a single data frame: ${block}`);
      }
      return block !== `data: ${DONE_FRAME}`;
    })
    .map((block) => JSON.parse(block.slice("data: ".length)) as QaStreamChunk);

export interface SseEvent {
  readonly event: string;
  // biome-ignore lint/suspicious/noExplicitAny: test reader
  readonly data: any;
}

/**
 * The turn as the core's domain events, rebuilt from the chunks: `start` is `turn`, the first
 * `data-sentence` of an id is `sentence`, each later one is a `verdict` per citation whose level 3
 * changed, `finish` is `done`. The tests that assert the order and content of a turn read it this
 * way, so they keep their assertions across the wire format change.
 */
export const parseSse = (text: string): SseEvent[] => {
  const out: SseEvent[] = [];
  const seen = new Map<string, SentenceView>();
  let answerId = "";
  for (const chunk of parseChunks(text)) {
    switch (chunk.type) {
      case "start":
        answerId = chunk.messageId;
        out.push({
          event: "turn",
          data: {
            answerId,
            conversationId: chunk.messageMetadata.conversationId,
            turn: chunk.messageMetadata.turn,
          },
        });
        break;
      case "data-sources":
        out.push({ event: "sources", data: chunk.data });
        break;
      case "data-sentence": {
        const before = seen.get(chunk.id);
        seen.set(chunk.id, chunk.data);
        if (!before) {
          out.push({ event: "sentence", data: chunk.data });
          break;
        }
        for (const c of chunk.data.citations) {
          const prior = before.citations.find((x) => x.handle === c.handle);
          if (prior && prior.level3 !== c.level3) {
            out.push({
              event: "verdict",
              data: {
                handle: c.handle,
                sentenceIndex: chunk.data.index,
                level3: c.level3,
                reason: c.level3Reason,
              },
            });
          }
        }
        break;
      }
      case "data-abstain":
        out.push({ event: "abstain", data: chunk.data });
        break;
      case "error": {
        const sep = chunk.errorText.indexOf(": ");
        out.push({
          event: "error",
          data: { code: chunk.errorText.slice(0, sep), message: chunk.errorText.slice(sep + 2) },
        });
        break;
      }
      case "finish":
        out.push({
          event: "done",
          data: { answerId, cutOff: chunk.messageMetadata.cutOff === true },
        });
        break;
    }
  }
  return out;
};

/** Waits until the answer's level 3 has ended, then returns the record. */
export const settledAnswer = async (h: Harness, answerId: string): Promise<AnswerRecord> => {
  for (let i = 0; i < 200; i++) {
    const rec = await h.store.get<AnswerRecord>("answer", answerId);
    if (rec && (rec.level3 === "finished" || rec.level3 === "deadline")) return rec;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("level 3 never settled");
};
