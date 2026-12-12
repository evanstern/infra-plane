import type { CitationView, QaStreamChunk, SentenceView } from "@infra-plane/contracts";
import { qaStreamChunkSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { createQaStreamEmitter } from "../src/api/qa-stream.js";

const cite = (handle: string): CitationView => ({
  handle,
  source: "docs",
  title: "Restore runbook",
  snippet: "Restores take ten minutes.",
  ref: { locator: "runbook", version: "v1", url: null },
  updatedAt: "2026-12-10T10:00:00.000Z",
  kind: "document",
  level1: "pass",
  level2: "pass",
  level3: "checking",
  level3Reason: null,
});

const sentence = (index: number, handles: string[]): SentenceView => ({
  index,
  text: `Claim ${index}.`,
  citations: handles.map(cite),
  uncited: false,
  heading: false,
  provenance: null,
});

const verdict = (
  handle: string,
  sentenceIndex: number,
  level3: "supported" | "unsupported" | "not-verified" = "supported",
  reason: "deadline" | null = null,
) => ({ type: "verdict" as const, data: { handle, sentenceIndex, level3, reason } });

describe("createQaStreamEmitter", () => {
  it("maps the turn event to a start chunk with the answer id and metadata", () => {
    const e = createQaStreamEmitter();
    expect(
      e.chunksFor({
        type: "turn",
        data: { answerId: "a1", conversationId: "c1", turn: 2 },
      }),
    ).toEqual([
      { type: "start", messageId: "a1", messageMetadata: { conversationId: "c1", turn: 2 } },
    ]);
  });

  it("maps sources, sentence and abstain to data parts with stable ids", () => {
    const e = createQaStreamEmitter();
    const sources = { searched: ["docs"], timedOut: [], failed: [] };
    expect(e.chunksFor({ type: "sources", data: sources })).toEqual([
      { type: "data-sources", id: "sources", data: sources },
    ]);
    expect(e.chunksFor({ type: "sentence", data: sentence(3, ["S1"]) })).toEqual([
      { type: "data-sentence", id: "s3", data: sentence(3, ["S1"]) },
    ]);
    const abstain = { reason: "no-hits" as const, searched: ["docs"], retract: false };
    expect(e.chunksFor({ type: "abstain", data: abstain })).toEqual([
      { type: "data-abstain", id: "abstain", data: abstain },
    ]);
  });

  it("maps an error event to an error chunk with `<code>: <message>`", () => {
    const e = createQaStreamEmitter();
    expect(
      e.chunksFor({
        type: "error",
        data: { code: "model-unavailable", message: "The model is down." },
      }),
    ).toEqual([{ type: "error", errorText: "model-unavailable: The model is down." }]);
  });

  it("maps done, and the closing finish, to a finish chunk carrying cutOff", () => {
    const e = createQaStreamEmitter();
    expect(e.chunksFor({ type: "done", data: { answerId: "a1", cutOff: true } })).toEqual([
      { type: "finish", messageMetadata: { cutOff: true } },
    ]);
    expect(e.finish(false)).toEqual({ type: "finish", messageMetadata: { cutOff: false } });
  });

  it("sends the sentence again, same id, with the verdict's citation updated", () => {
    const e = createQaStreamEmitter();
    e.chunksFor({ type: "sentence", data: sentence(1, ["S1", "S2"]) });
    const [first] = e.chunksFor(verdict("S2", 1, "not-verified", "deadline"));
    expect(first).toEqual({
      type: "data-sentence",
      id: "s1",
      data: {
        ...sentence(1, ["S1", "S2"]),
        citations: [
          cite("S1"),
          { ...cite("S2"), level3: "not-verified", level3Reason: "deadline" },
        ],
      },
    });
    // The next verdict builds on the first: both citations are settled in the second chunk.
    const [second] = e.chunksFor(verdict("S1", 1, "supported"));
    expect(
      (second as Extract<QaStreamChunk, { type: "data-sentence" }>).data.citations.map(
        (c) => c.level3,
      ),
    ).toEqual(["supported", "not-verified"]);
  });

  it("does not mutate the sentence view it was handed", () => {
    const e = createQaStreamEmitter();
    const view = sentence(0, ["S1"]);
    e.chunksFor({ type: "sentence", data: view });
    e.chunksFor(verdict("S1", 0));
    expect(view.citations[0]?.level3).toBe("checking");
  });

  it("sends nothing for a verdict of a sentence it has not seen, or a handle it does not hold", () => {
    const e = createQaStreamEmitter();
    expect(e.chunksFor(verdict("S1", 7))).toEqual([]);
    e.chunksFor({ type: "sentence", data: sentence(0, ["S1"]) });
    expect(e.chunksFor(verdict("S9", 0))).toEqual([]);
  });

  it("sends nothing for a verdict after a retracting abstention", () => {
    const e = createQaStreamEmitter();
    e.chunksFor({ type: "sentence", data: sentence(0, ["S1"]) });
    e.chunksFor({
      type: "abstain",
      data: { reason: "all-citations-failed", searched: ["docs"], retract: true },
    });
    expect(e.chunksFor(verdict("S1", 0))).toEqual([]);
  });

  it("keeps sending verdicts after an abstention that does not retract", () => {
    const e = createQaStreamEmitter();
    e.chunksFor({ type: "sentence", data: sentence(0, ["S1"]) });
    e.chunksFor({ type: "abstain", data: { reason: "no-hits", searched: [], retract: false } });
    expect(e.chunksFor(verdict("S1", 0))).toHaveLength(1);
  });

  it("maps a tool event to a data-tool part whose id is the call id, so a settled step replaces its running one", () => {
    const e = createQaStreamEmitter();
    const running = {
      callId: "call-1",
      operation: "get_vm",
      arguments: { vm: "vm-example-01" },
      state: "running" as const,
      durationMs: null,
      summary: null,
      handle: null,
    };
    const settled = {
      ...running,
      state: "succeeded" as const,
      durationMs: 14,
      summary: "vm-example-01 running",
      handle: "S2",
    };
    const first = e.chunksFor({ type: "tool", data: running });
    const second = e.chunksFor({ type: "tool", data: settled });
    expect(first).toEqual([{ type: "data-tool", id: "call-1", data: running }]);
    expect(second).toEqual([{ type: "data-tool", id: "call-1", data: settled }]);
    for (const c of [...first, ...second])
      expect(qaStreamChunkSchema.safeParse(c).success).toBe(true);
  });

  it("maps a display event to a data-display part whose id is the display id", () => {
    const e = createQaStreamEmitter();
    const data = {
      id: "call-3",
      kind: "log" as const,
      handle: "S4",
      caption: "Task log",
      cap: null,
      fallbackText: "line one",
      asOf: "2026-12-10T10:00:00.000Z",
      openFullSize: null,
      payload: { lines: [{ at: null, text: "line one" }] },
    };
    const chunks = e.chunksFor({ type: "display", data });
    expect(chunks).toEqual([{ type: "data-display", id: "call-3", data }]);
    for (const c of chunks) expect(qaStreamChunkSchema.safeParse(c).success).toBe(true);
  });

  it("emits only chunks the contract schema accepts, and never a text chunk", () => {
    const e = createQaStreamEmitter();
    const chunks = [
      ...e.chunksFor({ type: "turn", data: { answerId: "a", conversationId: "c", turn: 1 } }),
      ...e.chunksFor({ type: "sources", data: { searched: [], timedOut: [], failed: [] } }),
      ...e.chunksFor({ type: "sentence", data: sentence(0, ["S1"]) }),
      ...e.chunksFor(verdict("S1", 0)),
      e.finish(false),
    ];
    for (const c of chunks) {
      expect(qaStreamChunkSchema.safeParse(c).success).toBe(true);
      expect(c.type.startsWith("text-")).toBe(false);
    }
  });
});

describe("ui-intent events (spec 042)", () => {
  it("maps to a data-ui-intent part whose id is the call id", () => {
    const e = createQaStreamEmitter();
    const data = {
      callId: "call-1",
      intent: "navigate" as const,
      input: { to: "/inbox" },
    };
    expect(e.chunksFor({ type: "ui-intent", data })).toEqual([
      { type: "data-ui-intent", id: "call-1", data },
    ]);
  });
});
