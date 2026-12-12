// Spec 028 FR-008: the real response of the composed app, read by the AI SDK's own UI message
// stream reader. `ai` is a development dependency for this test alone.
import {
  type QaDataParts,
  type QaMessageMetadata,
  qaDataPartSchemas,
  qaStreamChunkSchema,
} from "@infra-plane/contracts";
import {
  parseJsonEventStream,
  readUIMessageStream,
  type UIMessage,
  type UIMessageChunk,
  uiMessageChunkSchema,
} from "ai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, ORIGIN, signIn, startHarness } from "./harness.js";
import { parseChunks, qaFixture, settledAnswer } from "./qa-support.js";

type QaMessage = UIMessage<QaMessageMetadata, QaDataParts>;

let h: Harness;
const fixture = qaFixture({}, { maxTurns: 20 });
beforeAll(async () => {
  h = await startHarness({ qa: fixture.qa });
});
afterAll(async () => {
  await h.close();
});

const postTurn = async (question: string): Promise<Response> => {
  const r = await signIn(h, "operator@example.internal");
  const ctx = await h.app.request("/__test/web-context", {
    headers: { cookie: `ip_session=${r.cookie}` },
  });
  const csrf = ((await ctx.json()) as { csrfToken: string }).csrfToken;
  return h.app.request("/api/qa/turns", {
    method: "POST",
    headers: {
      cookie: `ip_session=${r.cookie}`,
      origin: ORIGIN,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ question }),
  });
};

/** Reads a response with the SDK: its SSE parser, its chunk schema, its message reader. */
const readWithSdk = async (res: Response) => {
  if (!res.body) throw new Error("no body");
  const errors: string[] = [];
  const chunks = parseJsonEventStream({
    stream: res.body,
    schema: uiMessageChunkSchema,
  }).pipeThrough(
    new TransformStream<
      { success: boolean; value?: UIMessageChunk; error?: unknown },
      UIMessageChunk
    >({
      transform(result, controller) {
        if (!result.success || !result.value) throw result.error ?? new Error("bad chunk");
        controller.enqueue(result.value);
      },
    }),
  );
  let message: QaMessage | undefined;
  const snapshots: QaMessage[] = [];
  for await (const m of readUIMessageStream<QaMessage>({
    stream: chunks,
    onError: (e) => errors.push(e instanceof Error ? e.message : String(e)),
  })) {
    message = m;
    snapshots.push(structuredClone(m));
  }
  if (!message) throw new Error("the reader produced no message");
  return { message, snapshots, errors };
};

type DataPart = { type: string; id?: string; data: unknown };
const dataParts = (m: QaMessage, type: string): DataPart[] =>
  (m.parts as DataPart[]).filter((p) => p.type === type);

describe("the answer stream, read by the AI SDK", () => {
  it("answers with the protocol's header, content type and a closing [DONE]", async () => {
    const res = await postTurn("how long do restores take?");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");
    const text = await res.text();
    const blocks = text.split("\n\n").filter((b) => b.trim() !== "");
    // Every frame is one `data:` line with no event name; the last one is [DONE].
    for (const b of blocks) expect(b).toMatch(/^data: [^\n]*$/);
    expect(blocks.at(-1)).toBe("data: [DONE]");
    const chunks = parseChunks(text);
    expect(chunks.at(0)?.type).toBe("start");
    expect(chunks.at(-1)?.type).toBe("finish");
    expect(chunks.some((c) => c.type.startsWith("text-"))).toBe(false);
    for (const c of chunks) expect(qaStreamChunkSchema.safeParse(c).success).toBe(true);
  });

  it("reads an answered turn, with a late verdict, into one message", async () => {
    const res = await postTurn("how long do restores take?");
    const { message, snapshots, errors } = await readWithSdk(res);
    expect(errors).toEqual([]);
    expect(message.role).toBe("assistant");
    expect(message.metadata).toMatchObject({ turn: expect.any(Number), cutOff: false });
    expect(message.metadata?.conversationId).toEqual(expect.any(String));
    // The message id is the answer id: the record exists and is this turn's.
    const rec = await settledAnswer(h, message.id);
    expect(rec).toMatchObject({ state: "answered" });

    expect(dataParts(message, "data-sources")).toHaveLength(1);
    expect(dataParts(message, "data-sources")[0]?.data).toEqual({
      searched: ["docs", "hypervisor"],
      timedOut: [],
      failed: [],
      optedIn: [],
    });
    const sentences = dataParts(message, "data-sentence");
    expect(sentences.map((p) => p.id)).toEqual(["s0", "s1"]);
    // Each sentence is one part, updated in place: the verdict did not add a part.
    for (const p of sentences) {
      const view = qaDataPartSchemas.sentence.parse(p.data);
      expect(view.citations.length).toBeGreaterThan(0);
      for (const c of view.citations) expect(c.level3).toBe("supported");
    }
    expect(message.parts.filter((p) => p.type === "data-sentence")).toHaveLength(2);
    // The late verdict is visible in the snapshots: a sentence part first read `checking`.
    const firstCheckingIdx = snapshots.findIndex((m) =>
      dataParts(m, "data-sentence").some((p) =>
        (p.data as { citations: { level3: string }[] }).citations.some(
          (c) => c.level3 === "checking",
        ),
      ),
    );
    expect(firstCheckingIdx).toBeGreaterThanOrEqual(0);
    expect(dataParts(message, "data-abstain")).toHaveLength(0);
  });

  it("reads an abstained turn with its reason, sources and retract flag", async () => {
    const res = await postTurn("zebra migration");
    const { message, errors } = await readWithSdk(res);
    expect(errors).toEqual([]);
    expect(dataParts(message, "data-sentence")).toHaveLength(0);
    const abstain = dataParts(message, "data-abstain");
    expect(abstain).toHaveLength(1);
    expect(qaDataPartSchemas.abstain.parse(abstain[0]?.data)).toEqual({
      reason: "no-hits",
      searched: ["docs", "hypervisor"],
      retract: false,
    });
    expect(message.metadata?.cutOff).toBe(false);
  });

  it("keeps the sentences of a retracted turn in the message and flags the abstention", async () => {
    fixture.llm.script({ match: "zqsdkretract", deltas: ["Pigs fly [S9]."] });
    const { message } = await readWithSdk(await postTurn("restores zqsdkretract"));
    expect(dataParts(message, "data-sentence")).toHaveLength(1);
    const abstain = qaDataPartSchemas.abstain.parse(dataParts(message, "data-abstain")[0]?.data);
    expect(abstain).toMatchObject({ reason: "all-citations-failed", retract: true });
  });

  it("reads a failing model as an error chunk, then ends cleanly", async () => {
    fixture.llm.script({ match: "zqsdkfail", fail: "Unreachable" });
    const res = await postTurn("restores zqsdkfail");
    const text = await res.text();
    // The raw frames: an error chunk, the finish chunk, then [DONE].
    const chunks = parseChunks(text);
    expect(chunks.at(-2)).toMatchObject({
      type: "error",
      errorText: expect.stringMatching(/^model-unavailable: \S/),
    });
    expect(chunks.at(-1)?.type).toBe("finish");
    expect(text.trimEnd().endsWith("data: [DONE]")).toBe(true);
    // And through the SDK: the error is reported and the message still completes.
    fixture.llm.script({ match: "zqsdkfail", fail: "Unreachable" });
    const { message, errors } = await readWithSdk(await postTurn("restores zqsdkfail"));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^model-unavailable: /);
    expect(message.metadata).toMatchObject({ cutOff: false });
  });

  it("ignores a heartbeat comment: the SDK reader reads a stream that carries one", async () => {
    const body = [
      `data: ${JSON.stringify({ type: "start", messageId: "a1", messageMetadata: { conversationId: "c1", turn: 1 } })}`,
      ": heartbeat",
      `data: ${JSON.stringify({ type: "finish", messageMetadata: { cutOff: false } })}`,
      "data: [DONE]",
      "",
    ].join("\n\n");
    const { message, errors } = await readWithSdk(new Response(body));
    expect(errors).toEqual([]);
    expect(message.id).toBe("a1");
    expect(message.metadata).toEqual({ conversationId: "c1", turn: 1, cutOff: false });
  });
});
