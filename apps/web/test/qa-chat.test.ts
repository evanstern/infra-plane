// The chat state under the Q&A screen: the request, refusals, and how the SDK's reading of the
// answer stream ends up as turns (spec 029). The stream is real SDK code over a stubbed fetch.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../app/lib/api";
import { ask, findChat, type QaChatEntry, resetChats } from "../app/lib/qa-chat";
import { stableTurns, type TurnState, turnsFromChat } from "../app/lib/qa-turn";
import { DONE_FRAME, type Step, wireFrames } from "./qa-wire";

const cite = (handle: string, level3: string = "checking") => ({
  handle,
  source: "demo",
  title: "Runbook",
  snippet: "Restart with vm.reboot.",
  ref: { locator: "runbook-7", version: "v3", url: null },
  updatedAt: "2026-12-08T09:00:00Z",
  kind: "document",
  level1: "pass",
  level2: "pass",
  level3,
  level3Reason: null,
});
const sentence = (index: number, handles: string[] = ["S1"]) => ({
  index,
  text: `Claim ${index} ${handles.map((h) => `[${h}]`).join("")}.`,
  citations: handles.map((h) => cite(h)),
  uncited: false,
  provenance: null,
  heading: false,
});

const START: Step = ["turn", { answerId: "a1", conversationId: "urn:c:1", turn: 1 }];
const FINISH: Step = ["done", { answerId: "a1", cutOff: false }];

/** A response that delivers `text` in pieces of `size` bytes (all at once when omitted). */
function sseResponse(text: string, size?: number): Response {
  const bytes = new TextEncoder().encode(text);
  const pieces: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size ?? bytes.length)
    pieces.push(bytes.slice(i, i + (size ?? bytes.length)));
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of pieces) c.enqueue(p);
      c.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}
const sse = (steps: Step[], size?: number): Response =>
  sseResponse(wireFrames(steps) + DONE_FRAME, size);

const stub = (respond: (n: number) => Response | Promise<Response>) => {
  let n = 0;
  const fetchMock = vi.fn(async () => respond(n++));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

const settled = (entry: QaChatEntry) =>
  vi.waitFor(() => expect(["ready", "error"]).toContain(entry.chat.status));

const turnsOf = (entry: QaChatEntry): TurnState[] =>
  turnsFromChat(entry.chat.messages, {
    open: entry.chat.status === "submitted" || entry.chat.status === "streaming",
    streamErrors: entry.streamErrors,
  });

/** Asks and waits for the stream to end; the turns the chat ends with. */
async function run(response: Response | (() => Response)): Promise<TurnState[]> {
  stub(() => (typeof response === "function" ? response() : response));
  const entry = await ask("Q?", null, "tok", null);
  await settled(entry);
  return turnsOf(entry);
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetChats();
});

describe("the request", () => {
  it("posts { question } with the CSRF header for a new conversation", async () => {
    const fetchMock = stub(() => sse([START, FINISH]));
    const entry = await ask("How do I restart demo-web?", null, "tok-1", null);
    await settled(entry);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/qa/turns");
    expect(init.method).toBe("POST");
    const headers = new Headers(init.headers);
    expect(headers.get("x-csrf-token")).toBe("tok-1");
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("accept")).toBe("text/event-stream");
    expect(init.credentials).toBe("same-origin");
    expect(JSON.parse(String(init.body))).toEqual({ question: "How do I restart demo-web?" });
  });

  it("adds the conversation id for a follow-up, and sends the CSRF header empty when unknown", async () => {
    const fetchMock = stub(() => sse([START, FINISH]));
    const entry = await ask("More?", "urn:c:1", null, null);
    await settled(entry);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ question: "More?", conversationId: "urn:c:1" });
    expect(new Headers(init.headers).get("x-csrf-token")).toBe("");
  });

  it("registers the chat under the conversation once the turn is claimed", async () => {
    stub(() => sse([START, FINISH]));
    const entry = await ask("Q?", null, "tok", null);
    expect(entry.conversationId).toBe("urn:c:1");
    expect(findChat("urn:c:1")).toBe(entry);
  });
});

describe("refusals before the stream", () => {
  it("maps the JSON error envelope to an ApiError with its code and message, and adds no turn", async () => {
    stub(() => Response.json({ error: { code: "turn-limit", message: "limit" } }, { status: 409 }));
    const err = await ask("Q?", "urn:c:1", "tok", null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: "turn-limit", message: "limit" });
    const entry = findChat("urn:c:1");
    expect(entry?.chat.messages).toEqual([]);
    expect(entry?.chat.status).toBe("ready");
  });

  it("falls back to the status line for a body that is not an envelope", async () => {
    stub(() => new Response("nope", { status: 500 }));
    const err = await ask("Q?", null, "tok", null).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 500, code: null, message: "Request failed (500)" });
  });

  it("refuses a second question while the first still streams, with the turn-running code", async () => {
    let close = (): void => {};
    stub(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(new TextEncoder().encode(wireFrames([START])));
              close = () => c.close();
            },
          }),
        ),
    );
    const entry = await ask("Q?", null, "tok", null);
    const err = await ask("Again?", null, "tok", entry).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 409, code: "turn-running" });
    close();
    await settled(entry);
  });

  it("rejects when the stream ends before the turn is claimed, and leaves no message", async () => {
    stub(() => sse([["sources", { searched: ["demo"], timedOut: [], failed: [] }]]));
    const err = await ask("Q?", "urn:c:1", "tok", null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe("The stream ended before the server claimed the turn.");
    expect(findChat("urn:c:1")?.chat.messages).toEqual([]);
  });
});

describe("how a stream ends", () => {
  it("finish: done, with the cut-off flag from the finish chunk", async () => {
    const [t] = await run(sse([START, ["sentence", sentence(0)], ["done", { cutOff: true }]]));
    expect(t).toMatchObject({
      status: "done",
      cutOff: true,
      turn: 1,
      answerId: "a1",
      question: "Q?",
    });
  });

  it("an error chunk: the turn shows the code and message, ends done, open chips not verified", async () => {
    const [t] = await run(
      sse([
        START,
        ["sentence", sentence(0)],
        ["error", { code: "model-unavailable", message: "The model is down." }],
        FINISH,
      ]),
    );
    expect(t?.error).toEqual({ code: "model-unavailable", message: "The model is down." });
    expect(t?.status).toBe("done");
    expect(t?.sentences[0]?.citations[0]).toMatchObject({
      level3: "not-verified",
      level3Reason: "interrupted",
    });
  });

  it("an error code outside the registry reads as internal", async () => {
    const [t] = await run(
      sseResponse(
        `${wireFrames([START])}data: {"type":"error","errorText":"forbidden: nope"}\n\n${wireFrames([FINISH])}${DONE_FRAME}`,
      ),
    );
    expect(t?.error).toEqual({ code: "internal", message: "forbidden: nope" });
  });

  it("a stream that closes without finish: interrupted, open chips not verified", async () => {
    const [t] = await run(sseResponse(wireFrames([START, ["sentence", sentence(0)]])));
    expect(t?.status).toBe("interrupted");
    expect(t?.error).toBeNull();
    expect(t?.sentences[0]?.citations[0]).toMatchObject({
      level3: "not-verified",
      level3Reason: "interrupted",
    });
  });

  it("a connection that fails mid-stream: interrupted", async () => {
    let sent = false;
    const [t] = await run(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            // The first read delivers the opening frames, the second fails.
            pull(c) {
              if (sent) c.error(new TypeError("network error"));
              else
                c.enqueue(new TextEncoder().encode(wireFrames([START, ["sentence", sentence(0)]])));
              sent = true;
            },
          }),
        ),
    );
    expect(t?.status).toBe("interrupted");
  });

  it("reads the whole stream: sources, a sentence, late verdicts, finish", async () => {
    const steps: Step[] = [
      START,
      ["sources", { searched: ["demo"], timedOut: ["slow"], failed: [] }],
      ["sentence", sentence(0, ["S1", "S2"])],
      ["verdict", { handle: "S1", sentenceIndex: 0, level3: "supported", reason: null }],
      ["verdict", { handle: "S2", sentenceIndex: 0, level3: "not-verified", reason: "deadline" }],
      FINISH,
    ];
    const [t] = await run(sse(steps));
    expect(t?.timedOut).toEqual(["slow"]);
    expect(t?.sentences[0]?.citations.map((c) => c.level3)).toEqual(["supported", "not-verified"]);
    expect(t?.sentences[0]?.citations[1]?.level3Reason).toBe("deadline");
    expect(t?.status).toBe("done");
  });
});

describe("what the SDK does with the wire (parser cases of the old client)", () => {
  const steps: Step[] = [
    START,
    ["sources", { searched: ["d"], timedOut: [], failed: [] }],
    ["sentence", sentence(0)],
    FINISH,
  ];

  it("reads a stream delivered one byte at a time as the same turn", async () => {
    const whole = await run(sse(steps));
    resetChats();
    const bytewise = await run(sse(steps, 1));
    expect(bytewise).toEqual(whole);
  });

  it("reads a frame split at any byte", async () => {
    const text = wireFrames([START, FINISH]) + DONE_FRAME;
    const whole = await run(sseResponse(text));
    for (const cut of [1, 7, 33, Math.floor(text.length / 2), text.length - 3]) {
      resetChats();
      const halves = await run(
        () =>
          new Response(
            new ReadableStream<Uint8Array>({
              start(c) {
                const b = new TextEncoder().encode(text);
                c.enqueue(b.slice(0, cut));
                c.enqueue(b.slice(cut));
                c.close();
              },
            }),
          ),
      );
      expect(halves).toEqual(whole);
    }
  });

  it("accepts CRLF line endings and multi-line data", async () => {
    const [t] = await run(
      sseResponse(
        `${wireFrames([START])}data: {"type":"finish",\r\ndata: "messageMetadata":{"cutOff":false}}\r\n\r\n`,
      ),
    );
    expect(t?.status).toBe("done");
  });

  // Differs from the old parser, which dropped these frames and read on: the SDK validates every
  // chunk and fails the stream on one it cannot read. The server never sends them (spec 028), so
  // the turn ends as interrupted, with its open chips not verified.
  it.each([
    ["an unknown chunk type", 'data: {"type":"mystery"}\n\n'],
    ["data that is not JSON", "data: not json\n\n"],
    [
      "a data part that fails its contract schema",
      wireFrames([["abstain", { reason: "because", searched: [], retract: false }]]),
    ],
  ])("ends the turn as interrupted on %s", async (_name, frame) => {
    const [t] = await run(
      sseResponse(
        `${wireFrames([START, ["sentence", sentence(0)]])}${frame}${wireFrames([FINISH])}${DONE_FRAME}`,
      ),
    );
    expect(t?.status).toBe("interrupted");
    expect(t?.sentences[0]?.citations[0]?.level3).toBe("not-verified");
  });

  it("ignores comments (the heartbeat)", async () => {
    const [t] = await run(
      sseResponse(`: keep-alive\n\n${wireFrames([START, FINISH])}${DONE_FRAME}`),
    );
    expect(t?.status).toBe("done");
  });
});

describe("tool calls on the stream", () => {
  const call = (state: string, extra: object = {}) => [
    "tool",
    {
      callId: "call-1",
      operation: "get_vm",
      arguments: { vm: "vm-example-01" },
      state,
      durationMs: state === "running" ? null : 14,
      summary: state === "running" ? null : "vm-example-01 is running",
      handle: null,
      ...extra,
    },
  ];

  it("shows one step per call id: the settled part replaces the running one", async () => {
    const [t] = await run(
      sse([
        START,
        call("running") as Step,
        call("succeeded", { handle: "S2" }) as Step,
        ["sentence", sentence(0)],
        FINISH,
      ]),
    );
    expect(t?.toolCalls).toHaveLength(1);
    expect(t?.toolCalls?.[0]).toMatchObject({ state: "succeeded", durationMs: 14, handle: "S2" });
  });

  it("leaves a turn without tools with no toolCalls field", async () => {
    const [t] = await run(sse([START, ["sentence", sentence(0)], FINISH]));
    expect(t && "toolCalls" in t).toBe(false);
  });
});

describe("a sentence sent again", () => {
  it("replaces the sentence in place, one part per sentence", async () => {
    const changed = { ...sentence(0), text: "Reworded [S1]." };
    const [t] = await run(sse([START, ["sentence", sentence(0)], ["sentence", changed], FINISH]));
    expect(t?.sentences).toHaveLength(1);
    expect(t?.sentences[0]?.text).toBe("Reworded [S1].");
  });

  it("shares the turn and the sentence when nothing changed, so no state changes", async () => {
    stub(() => sse([START, ["sentence", sentence(0)], FINISH]));
    const entry = await ask("Q?", null, "t", null);
    await settled(entry);
    const first = turnsOf(entry);
    // The chat's messages are new objects after every write; the view must not be.
    const again = stableTurns(
      first,
      turnsFromChat(structuredClone(entry.chat.messages), {
        open: false,
        streamErrors: entry.streamErrors,
      }),
    );
    expect(again).toBe(first);
    expect(again[0]?.sentences[0]).toBe(first[0]?.sentences[0]);
  });
});

describe("two conversations at once", () => {
  it("keeps separate chats and turns", async () => {
    stub((n) =>
      sse([
        ["turn", { answerId: `a${n}`, conversationId: `urn:c:${n}`, turn: 1 }],
        ["sentence", { ...sentence(0), text: `Answer ${n} [S1].` }],
        FINISH,
      ]),
    );
    const one = await ask("One?", null, "t", null);
    const two = await ask("Two?", null, "t", null);
    await settled(one);
    await settled(two);
    expect(one).not.toBe(two);
    expect(turnsOf(one).map((t) => t.question)).toEqual(["One?"]);
    expect(turnsOf(two).map((t) => t.question)).toEqual(["Two?"]);
    expect(turnsOf(two)[0]?.sentences[0]?.text).toBe("Answer 1 [S1].");
  });
});

describe("display blocks on the stream", () => {
  const display = (extra: object = {}) =>
    [
      "display",
      {
        id: "display-call-1",
        kind: "log",
        handle: "S1",
        caption: "Task log",
        cap: null,
        fallbackText: "line one",
        asOf: "2026-12-10T10:00:00.000Z",
        openFullSize: null,
        payload: { lines: [{ at: null, text: "line one" }] },
        ...extra,
      },
    ] as Step;

  it("shows one block per display id, in the order asked", async () => {
    const [t] = await run(
      sse([
        START,
        ["sentence", sentence(0)],
        display(),
        display({ id: "display-call-2", caption: "Second" }),
        display({ caption: "Task log, again" }),
        FINISH,
      ]),
    );
    expect(t?.displays?.map((d) => [d.id, d.caption])).toEqual([
      ["display-call-1", "Task log, again"],
      ["display-call-2", "Second"],
    ]);
  });

  it("leaves a turn without displays with no displays field", async () => {
    const [t] = await run(sse([START, ["sentence", sentence(0)], FINISH]));
    expect(t && "displays" in t).toBe(false);
  });
});
