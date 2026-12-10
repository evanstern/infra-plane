import { describe, expect, it } from "vitest";
import {
  applyEvent,
  type CitationView,
  closeTurn,
  newTurn,
  type QaStreamEvent,
  type SentenceView,
  SseParser,
} from "../app/lib/qa-stream";
import { DONE_FRAME, wireFrames } from "./qa-wire";

// One step of a turn as the wire frame that carries it (spec 028).
const frame = (event: string, data: unknown): string => wireFrames([[event, data]]);
// A parser that has read the turn's opening frame: `finish` carries no answer id, so a lone
// `done` event takes it from the `start` that came before.
const parserAfterStart = (answerId: string): SseParser => {
  const p = new SseParser();
  p.feed(frame("turn", { answerId, conversationId: "c1", turn: 1 }));
  return p;
};

const cite = (handle: string, level3: CitationView["level3"] = "checking"): CitationView => ({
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

const sentence = (index: number, handles: string[], uncited = false): SentenceView => ({
  index,
  text: `Claim ${index} ${handles.map((h) => `[${h}]`).join("")}.`,
  citations: handles.map((h) => cite(h)),
  uncited,
  heading: false,
});

describe("SseParser", () => {
  it("parses whole frames", () => {
    const p = new SseParser();
    const out = p.feed(frame("turn", { answerId: "a1", conversationId: "c1", turn: 1 }));
    expect(out).toEqual([
      { type: "turn", data: { answerId: "a1", conversationId: "c1", turn: 1 } },
    ]);
  });

  it("joins a frame split across chunks, at any byte", () => {
    const text = frame("done", { answerId: "a1", cutOff: false });
    for (let cut = 1; cut < text.length; cut++) {
      const p = parserAfterStart("a1");
      const out = [...p.feed(text.slice(0, cut)), ...p.feed(text.slice(cut))];
      expect(out).toEqual([{ type: "done", data: { answerId: "a1", cutOff: false } }]);
    }
  });

  it("returns several frames from one chunk, in order", () => {
    const p = new SseParser();
    const out = p.feed(
      wireFrames([
        ["sentence", sentence(0, ["S1"])],
        ["verdict", { handle: "S1", sentenceIndex: 0, level3: "supported", reason: null }],
      ]),
    );
    expect(out.map((e) => e.type)).toEqual(["sentence", "verdict"]);
  });

  it("accepts CRLF line endings and multi-line data", () => {
    const p = parserAfterStart("a1");
    const out = p.feed(
      'data: {"type":"finish",\r\ndata: "messageMetadata":{"cutOff":false}}\r\n\r\n',
    );
    expect(out).toEqual([{ type: "done", data: { answerId: "a1", cutOff: false } }]);
  });

  it("drops comments, unknown events and data that is not JSON", () => {
    const p = parserAfterStart("a2");
    const out = p.feed(
      ': keep-alive\n\ndata: {"type":"mystery"}\n\ndata: not json\n\n' +
        frame("done", { answerId: "a2", cutOff: false }) +
        DONE_FRAME,
    );
    expect(out).toEqual([{ type: "done", data: { answerId: "a2", cutOff: false } }]);
  });

  it("drops a frame whose data fails its contract schema, and keeps the ones around it", () => {
    const p = new SseParser();
    const out = p.feed(
      frame("turn", { answerId: "a1", conversationId: "c1", turn: 1 }) +
        frame("abstain", { reason: "because", searched: [], retract: false }) +
        frame("done", { answerId: "a1" }) +
        'data: {"type":"error"}\n\n' +
        frame("done", { answerId: "a1", cutOff: false }),
    );
    expect(out.map((e) => e.type)).toEqual(["turn", "done"]);
  });
});

describe("SseParser, the chunks behind the events (spec 028)", () => {
  it("reads the whole stream: start, parts, a late verdict, an error, finish, [DONE]", () => {
    const p = new SseParser();
    const out = p.feed(
      wireFrames([
        ["turn", { answerId: "a1", conversationId: "c1", turn: 2 }],
        ["sources", { searched: ["demo"], timedOut: [], failed: [] }],
        ["sentence", sentence(0, ["S1", "S2"])],
        ["verdict", { handle: "S2", sentenceIndex: 0, level3: "not-verified", reason: "deadline" }],
        ["error", { code: "model-unavailable", message: "The model is down." }],
        ["done", { answerId: "a1", cutOff: true }],
      ]) + DONE_FRAME,
    );
    expect(out.map((e) => e.type)).toEqual([
      "turn",
      "sources",
      "sentence",
      "verdict",
      "error",
      "done",
    ]);
    expect(out[3]).toEqual({
      type: "verdict",
      data: { handle: "S2", sentenceIndex: 0, level3: "not-verified", reason: "deadline" },
    });
    expect(out[4]).toEqual({
      type: "error",
      data: { code: "model-unavailable", message: "The model is down." },
    });
    expect(out[5]).toEqual({ type: "done", data: { answerId: "a1", cutOff: true } });
  });

  it("gives the same turn state as the old event stream for the same turn", () => {
    const steps: [string, unknown][] = [
      ["turn", { answerId: "a1", conversationId: "c1", turn: 1 }],
      ["sources", { searched: ["demo"], timedOut: [], failed: [] }],
      ["sentence", sentence(0, ["S1"])],
      ["sentence", sentence(1, ["S2"])],
      ["verdict", { handle: "S1", sentenceIndex: 0, level3: "supported", reason: null }],
      ["verdict", { handle: "S2", sentenceIndex: 1, level3: "unsupported", reason: null }],
      ["done", { answerId: "a1", cutOff: false }],
    ];
    const fromWire = new SseParser().feed(wireFrames(steps)).reduce(applyEvent, newTurn("k", "Q?"));
    const direct = steps
      .map(([type, data]) => ({ type, data }) as QaStreamEvent)
      .reduce(applyEvent, newTurn("k", "Q?"));
    expect(fromWire).toEqual(direct);
  });

  it("reads an error code outside the registry as internal", () => {
    const out = new SseParser().feed('data: {"type":"error","errorText":"forbidden: nope"}\n\n');
    expect(out).toEqual([
      { type: "error", data: { code: "internal", message: "forbidden: nope" } },
    ]);
  });

  it("replaces a sentence that came again with anything but its level 3 changed", () => {
    const p = new SseParser();
    p.feed(frame("sentence", sentence(0, ["S1"])));
    const changed = { ...sentence(0, ["S1"]), text: "Reworded [S1]." };
    expect(p.feed(frame("sentence", changed))).toEqual([{ type: "sentence", data: changed }]);
  });

  it("says nothing for a sentence sent again unchanged", () => {
    const p = new SseParser();
    p.feed(frame("sentence", sentence(0, ["S1"])));
    expect(p.feed(frame("sentence", sentence(0, ["S1"])))).toEqual([]);
  });
});

describe("applyEvent", () => {
  const run = (events: QaStreamEvent[]) =>
    events.reduce(applyEvent, newTurn("k", "How do I restart demo-web?"));

  it("builds a turn from its events and settles each chip on its verdict", () => {
    const t = run([
      { type: "turn", data: { answerId: "a1", conversationId: "c1", turn: 2 } },
      { type: "sources", data: { searched: ["demo"], timedOut: ["slow"], failed: [] } },
      { type: "sentence", data: sentence(0, ["S1"]) },
      { type: "sentence", data: sentence(1, ["S1", "S2"]) },
      {
        type: "verdict",
        data: { handle: "S1", sentenceIndex: 1, level3: "supported", reason: null },
      },
      {
        type: "verdict",
        data: { handle: "S2", sentenceIndex: 1, level3: "unsupported", reason: null },
      },
    ]);
    expect(t.turn).toBe(2);
    expect(t.timedOut).toEqual(["slow"]);
    expect(t.sentences[0]?.citations[0]?.level3).toBe("checking");
    expect(t.sentences[1]?.citations.map((c) => c.level3)).toEqual(["supported", "unsupported"]);
  });

  it("keeps an uncited flag", () => {
    const t = run([{ type: "sentence", data: sentence(0, [], true) }]);
    expect(t.sentences[0]?.uncited).toBe(true);
  });

  it("retracts every released sentence on a late abstention", () => {
    const t = run([
      { type: "sentence", data: sentence(0, ["S1"]) },
      { type: "sentence", data: sentence(1, ["S2"]) },
      {
        type: "abstain",
        data: { reason: "all-citations-failed", searched: ["demo"], retract: true },
      },
    ]);
    expect(t.sentences).toEqual([]);
    expect(t.retracted).toBe(2);
    expect(t.abstain?.reason).toBe("all-citations-failed");
  });

  it("keeps sentences on an early abstention", () => {
    const t = run([
      { type: "abstain", data: { reason: "no-hits", searched: ["demo"], retract: false } },
    ]);
    expect(t.abstain?.searched).toEqual(["demo"]);
    expect(t.retracted).toBe(0);
  });

  it("records an error event", () => {
    const t = run([{ type: "error", data: { code: "model-unavailable", message: "down" } }]);
    expect(t.error?.code).toBe("model-unavailable");
  });

  it("ends done, and a done turn keeps its verdicts", () => {
    const t = run([
      { type: "sentence", data: sentence(0, ["S1"]) },
      {
        type: "verdict",
        data: { handle: "S1", sentenceIndex: 0, level3: "supported", reason: null },
      },
      { type: "done", data: { answerId: "a1", cutOff: false } },
    ]);
    expect(t.status).toBe("done");
    expect(closeTurn(t)).toBe(t);
  });

  it("records cutOff from done, and defaults to false", () => {
    const cut = run([{ type: "done", data: { answerId: "a1", cutOff: true } }]);
    expect(cut.cutOff).toBe(true);
    expect(run([{ type: "done", data: { answerId: "a1", cutOff: false } }]).cutOff).toBe(false);
  });

  it("marks a stream that closed early interrupted and its open chips not verified", () => {
    const t = closeTurn(run([{ type: "sentence", data: sentence(0, ["S1"]) }]));
    expect(t.status).toBe("interrupted");
    expect(t.sentences[0]?.citations[0]?.level3).toBe("not-verified");
    expect(t.sentences[0]?.citations[0]?.level3Reason).toBe("interrupted");
  });

  it("stores the reason of a verdict event", () => {
    const t = run([
      { type: "sentence", data: sentence(0, ["S1"]) },
      {
        type: "verdict",
        data: { handle: "S1", sentenceIndex: 0, level3: "not-verified", reason: "deadline" },
      },
    ]);
    expect(t.sentences[0]?.citations[0]?.level3Reason).toBe("deadline");
  });

  it("keeps a stored reason when done settles open chips", () => {
    const t = run([
      { type: "sentence", data: sentence(0, ["S1"]) },
      {
        type: "verdict",
        data: { handle: "S1", sentenceIndex: 0, level3: "not-verified", reason: "parse" },
      },
      { type: "done", data: { answerId: "a1", cutOff: false } },
    ]);
    expect(t.sentences[0]?.citations[0]?.level3Reason).toBe("parse");
  });
});
