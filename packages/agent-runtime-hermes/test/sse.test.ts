import { describe, expect, it } from "vitest";
import { createSseParser } from "../src/index.js";
import { fixture } from "./helpers.js";

const parseAll = (chunks: string[]) => {
  const p = createSseParser();
  const out = chunks.flatMap((c) => p.push(c));
  return [...out, ...p.end()];
};

describe("SSE parser", () => {
  it("drops keepalive comments and reads event/data frames", () => {
    const frames = parseAll([fixture("events-report.sse")]);
    // The true wire shape has no `event:` line: the type is in the payload, the seq in `id:`.
    expect(frames.map((f) => f.event)).toEqual([null, null, null, null, null, null]);
    expect(frames.map((f) => f.id)).toEqual(["0", "1", "2", "3", "4", "5"]);
    expect(frames.map((f) => JSON.parse(f.data).event)).toEqual([
      "message.delta",
      "message.delta",
      "tool.started",
      "tool.completed",
      "message.delta",
      "run.completed",
    ]);
  });

  it("is independent of chunk boundaries, down to single characters", () => {
    const text = fixture("events-report.sse").replace(/\n/g, "\r\n");
    const whole = parseAll([text]);
    expect(parseAll([...text])).toEqual(whole);
    expect(parseAll([text.slice(0, 37), text.slice(37, 120), text.slice(120)])).toEqual(whole);
  });

  it("joins multi-line data and keeps ids", () => {
    const [f] = parseAll(["id: 7\nevent: x\ndata: a\ndata: b\n\n"]);
    expect(f).toEqual({ event: "x", data: "a\nb", id: "7" });
  });

  it("holds an unterminated frame back until the stream ends cleanly", () => {
    const p = createSseParser();
    expect(p.push("event: a\ndata: {}")).toEqual([]);
    expect(p.end()).toEqual([{ event: "a", data: "{}", id: null }]);
  });
});
