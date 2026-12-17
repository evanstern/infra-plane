// The turn view model: messages to turns. These are the reducer cases of the old qa-stream.test.ts,
// case for case, against the new mapping (the stream itself is read by the SDK; see qa-chat.test.ts).
import { describe, expect, it } from "vitest";
import type { QaUIMessage } from "../app/lib/qa-message";
import {
  type CitationView,
  mergeTurns,
  type SentenceView,
  stableTurns,
  turnFromMessage,
  turnsFromChat,
} from "../app/lib/qa-turn";
import { messageFromSteps, turnOf } from "./qa-turn-fixture";
import type { Step } from "./qa-wire";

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
  provenance: null,
});

const verdict = (
  handle: string,
  sentenceIndex: number,
  level3: string,
  reason: string | null = null,
): Step => ["verdict", { handle, sentenceIndex, level3, reason }];
const finish = (cutOff = false): Step => ["done", { answerId: "a1", cutOff }];

describe("turnFromMessage (the old applyEvent cases)", () => {
  it("builds a turn from its parts and settles each chip on its verdict", () => {
    const t = turnOf([
      ["turn", { answerId: "a1", conversationId: "c1", turn: 2 }],
      ["sources", { searched: ["demo"], timedOut: ["slow"], failed: [] }],
      ["sentence", sentence(0, ["S1"])],
      ["sentence", sentence(1, ["S1", "S2"])],
      verdict("S1", 1, "supported"),
      verdict("S2", 1, "unsupported"),
    ]);
    expect(t.turn).toBe(2);
    expect(t.answerId).toBe("a1");
    expect(t.timedOut).toEqual(["slow"]);
    expect(t.sentences[0]?.citations[0]?.level3).toBe("checking");
    expect(t.sentences[1]?.citations.map((c) => c.level3)).toEqual(["supported", "unsupported"]);
  });

  it("keeps an uncited flag", () => {
    expect(turnOf([["sentence", sentence(0, [], true)]]).sentences[0]?.uncited).toBe(true);
  });

  it("retracts every released sentence on a late abstention", () => {
    const t = turnOf([
      ["sentence", sentence(0, ["S1"])],
      ["sentence", sentence(1, ["S2"])],
      ["abstain", { reason: "all-citations-failed", searched: ["demo"], retract: true }],
    ]);
    expect(t.sentences).toEqual([]);
    expect(t.retracted).toBe(2);
    expect(t.abstain?.reason).toBe("all-citations-failed");
  });

  it("keeps sentences on an early abstention", () => {
    const t = turnOf([["abstain", { reason: "no-hits", searched: ["demo"], retract: false }]]);
    expect(t.abstain?.searched).toEqual(["demo"]);
    expect(t.retracted).toBe(0);
  });

  it("records an error chunk", () => {
    const t = turnOf([["error", { code: "model-unavailable", message: "down" }]]);
    expect(t.error).toEqual({ code: "model-unavailable", message: "down" });
  });

  it("ends done, and a done turn keeps its verdicts", () => {
    const t = turnOf([["sentence", sentence(0, ["S1"])], verdict("S1", 0, "supported"), finish()]);
    expect(t.status).toBe("done");
    expect(t.sentences[0]?.citations[0]?.level3).toBe("supported");
  });

  it("records cutOff from finish, and is false without it", () => {
    expect(turnOf([finish(true)]).cutOff).toBe(true);
    expect(turnOf([finish(false)]).cutOff).toBe(false);
    expect(turnOf([]).cutOff).toBe(false);
  });

  it("marks a stream that closed early interrupted and its open chips not verified", () => {
    const t = turnOf([["sentence", sentence(0, ["S1"])]], { live: false });
    expect(t.status).toBe("interrupted");
    expect(t.sentences[0]?.citations[0]?.level3).toBe("not-verified");
    expect(t.sentences[0]?.citations[0]?.level3Reason).toBe("interrupted");
  });

  it("stores the reason of a verdict", () => {
    const t = turnOf([
      ["sentence", sentence(0, ["S1"])],
      verdict("S1", 0, "not-verified", "deadline"),
    ]);
    expect(t.sentences[0]?.citations[0]?.level3Reason).toBe("deadline");
  });

  it("keeps a stored reason when finish settles open chips", () => {
    const t = turnOf([
      ["sentence", sentence(0, ["S1"])],
      verdict("S1", 0, "not-verified", "parse"),
      finish(),
    ]);
    expect(t.sentences[0]?.citations[0]?.level3Reason).toBe("parse");
  });

  it("is streaming while the chat is open and the stream has not ended", () => {
    expect(turnOf([["sentence", sentence(0, ["S1"])]]).status).toBe("streaming");
  });
});

describe("the old parser and reducer cases that moved", () => {
  it("replaces a sentence that came again with anything but its level 3 changed", () => {
    const changed = { ...sentence(0, ["S1"]), text: "Reworded [S1]." };
    const t = turnOf([
      ["sentence", sentence(0, ["S1"])],
      ["sentence", changed],
    ]);
    expect(t.sentences).toEqual([changed]);
  });

  it("says nothing for a sentence sent again unchanged: the turn and sentence are shared", () => {
    const first = [turnOf([["sentence", sentence(0, ["S1"])]])];
    const next = [
      turnOf([
        ["sentence", sentence(0, ["S1"])],
        ["sentence", sentence(0, ["S1"])],
      ]),
    ];
    const shared = stableTurns(first, next);
    expect(shared).toBe(first);
    expect(shared[0]?.sentences[0]).toBe(first[0]?.sentences[0]);
  });

  it("shares the unchanged sentences when another one settles", () => {
    const first = [
      turnOf([
        ["sentence", sentence(0, ["S1"])],
        ["sentence", sentence(1, ["S2"])],
      ]),
    ];
    const next = [
      turnOf([
        ["sentence", sentence(0, ["S1"])],
        ["sentence", sentence(1, ["S2"])],
        verdict("S2", 1, "supported"),
      ]),
    ];
    const out = stableTurns(first, next);
    expect(out[0]).not.toBe(first[0]);
    expect(out[0]?.sentences[0]).toBe(first[0]?.sentences[0]);
    expect(out[0]?.sentences[1]?.citations[0]?.level3).toBe("supported");
  });
});

describe("turnsFromChat", () => {
  const user = (id: string, text: string): QaUIMessage => ({
    id,
    role: "user",
    parts: [{ type: "text", text }],
  });
  const assistant = (id: string, steps: Step[]) => ({
    ...messageFromSteps(steps).message,
    id,
  });
  const claim: Step = ["turn", { answerId: "x", conversationId: "c1", turn: 1 }];
  const none = { open: false, streamErrors: new Map() };

  it("pairs each question with its answer, in order", () => {
    const turns = turnsFromChat(
      [
        user("u1", "One?"),
        assistant("a1", [claim, finish()]),
        user("u2", "Two?"),
        assistant("a2", [claim, finish()]),
      ],
      none,
    );
    expect(turns.map((t) => [t.question, t.answerId])).toEqual([
      ["One?", "a1"],
      ["Two?", "a2"],
    ]);
  });

  it("shows no turn for a question the server has not claimed", () => {
    expect(turnsFromChat([user("u1", "One?")], { ...none, open: true })).toEqual([]);
    expect(
      turnsFromChat(
        [
          user("u1", "One?"),
          assistant("a1", [["sources", { searched: [], timedOut: [], failed: [] }]]),
        ],
        none,
      ),
    ).toEqual([]);
  });

  it("marks only the last answer of an open chat as streaming", () => {
    const turns = turnsFromChat(
      [user("u1", "One?"), assistant("a1", [claim]), user("u2", "Two?"), assistant("a2", [claim])],
      { open: true, streamErrors: new Map() },
    );
    expect(turns.map((t) => t.status)).toEqual(["interrupted", "streaming"]);
  });

  it("reads a stream error of the message as an error and a finished turn", () => {
    const [t] = turnsFromChat([user("u1", "One?"), assistant("a1", [claim])], {
      open: false,
      streamErrors: new Map([["a1", { code: "internal" as const, message: "boom" }]]),
    });
    expect(t).toMatchObject({ status: "done", error: { code: "internal", message: "boom" } });
  });
});

describe("mergeTurns", () => {
  it("puts a live turn over the stored copy of the same answer, in turn order", () => {
    const past = [
      {
        ...turnOf([["turn", { answerId: "a1", conversationId: "c", turn: 1 }], finish()]),
        key: "past-a1",
      },
      {
        ...turnOf([["turn", { answerId: "a2", conversationId: "c", turn: 2 }], finish()]),
        key: "past-a2",
      },
    ];
    const live = [
      { ...turnOf([["turn", { answerId: "a2", conversationId: "c", turn: 2 }]]), key: "live-a2" },
    ];
    expect(mergeTurns(past, live).map((t) => t.key)).toEqual(["past-a1", "live-a2"]);
  });

  it("keeps the view a stored turn was asked on when the live copy wins (spec 042)", () => {
    const stored = {
      ...turnOf([["turn", { answerId: "a1", conversationId: "c", turn: 1 }], finish()]),
      key: "past-a1",
      profileId: "estate.vm" as const,
    };
    const live = {
      ...turnOf([["turn", { answerId: "a1", conversationId: "c", turn: 1 }], finish()]),
      key: "live-a1",
    };
    const merged = mergeTurns([stored], [live]);
    expect(merged.map((t) => t.key)).toEqual(["live-a1"]);
    expect(merged[0]?.profileId).toBe("estate.vm");
  });
});

it("turnFromMessage is pure: the message is not changed", () => {
  const { message } = messageFromSteps([["sentence", sentence(0, ["S1"])]]);
  const before = structuredClone(message);
  turnFromMessage("k", "Q?", message, { streamError: null, live: false });
  expect(message).toEqual(before);
});

describe("the guard on a turn (spec 173)", () => {
  const reason = { code: "instruction-in-data", message: "Orders to the assistant." };

  it("reads data-guard as the turn's taint and leaves a clean turn without one", () => {
    const tainted = turnOf([
      ["guard", { taint: "tainted", reasons: [reason] }],
      ["done", { answerId: "a1", cutOff: false }],
    ]);
    expect(tainted.guard).toEqual({ taint: "tainted", reasons: [reason] });
    expect(turnOf([["done", { answerId: "a1", cutOff: false }]]).guard).toBeUndefined();
  });

  it("carries the guard's reasons on a held message or answer", () => {
    const t = turnOf([
      [
        "abstain",
        { reason: "guard-held-answer", searched: [], retract: true, guardReasons: [reason] },
      ],
    ]);
    expect(t.abstain?.reason).toBe("guard-held-answer");
    expect(t.abstain?.guardReasons).toEqual([reason]);
  });
});
