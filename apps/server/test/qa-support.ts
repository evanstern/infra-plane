// Shared by the Q&A surface tests: fake model and sources wired as QaPorts, an SSE reader and a
// poll for the background judge.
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

export interface SseEvent {
  readonly event: string;
  // biome-ignore lint/suspicious/noExplicitAny: test reader
  readonly data: any;
}

export const parseSse = (text: string): SseEvent[] =>
  text
    .split("\n\n")
    .map((block) => block.trim())
    .filter((block) => block !== "" && !block.startsWith(":"))
    .map((block) => {
      const event = /^event: (.*)$/m.exec(block)?.[1] ?? "message";
      const data = /^data: (.*)$/m.exec(block)?.[1] ?? "null";
      return { event, data: JSON.parse(data) };
    });

/** Waits until the answer's level 3 has ended, then returns the record. */
export const settledAnswer = async (h: Harness, answerId: string): Promise<AnswerRecord> => {
  for (let i = 0; i < 200; i++) {
    const rec = await h.store.get<AnswerRecord>("answer", answerId);
    if (rec && (rec.level3 === "finished" || rec.level3 === "deadline")) return rec;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("level 3 never settled");
};
