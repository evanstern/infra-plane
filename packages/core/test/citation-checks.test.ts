import { describe, expect, it } from "vitest";
import { checkSentence, extractQuotes, normaliseForQuote } from "../src/domain/citation-checks.js";

const supplied = new Map<string, string | null>([
  [
    "S1",
    'Backups run at 02:00 each night.  The policy says "keep thirty daily copies" for safety.',
  ],
  ["S2", "Restore uses the snapshot store."],
]);

describe("level 1", () => {
  it("keeps a valid marker and passes", () => {
    const r = checkSentence("Backups run nightly [S1].", supplied);
    expect(r.uncited).toBe(false);
    expect(r.droppedMarkers).toBe(0);
    expect(r.text).toBe("Backups run nightly [S1].");
    expect(r.citations).toEqual([{ handle: "S1", level1: "pass", level2: "n/a" }]);
  });
  it("drops an unsupplied marker and keeps the valid one", () => {
    const r = checkSentence("Backups run nightly [S9] and weekly [S1].", supplied);
    expect(r.text).toBe("Backups run nightly and weekly [S1].");
    expect(r.droppedMarkers).toBe(1);
    expect(r.citations.map((c) => c.handle)).toEqual(["S1"]);
  });
  it("flags a sentence uncited when every marker fails", () => {
    const r = checkSentence("Backups run nightly [S9][S10].", supplied);
    expect(r.uncited).toBe(true);
    expect(r.droppedMarkers).toBe(2);
    expect(r.citations).toEqual([]);
    expect(r.text).toBe("Backups run nightly.");
  });
  it("flags a sentence with no marker as uncited", () => {
    const r = checkSentence("Backups run nightly.", supplied);
    expect(r.uncited).toBe(true);
    expect(r.droppedMarkers).toBe(0);
  });
  it("leaves malformed markers as text, so the sentence is uncited", () => {
    const r = checkSentence("Backups run nightly [S 1] [s1].", supplied);
    expect(r.uncited).toBe(true);
    expect(r.text).toBe("Backups run nightly [S 1] [s1].");
  });
  it("lists a repeated handle once", () => {
    const r = checkSentence("A [S1] and B [S1] and C [S2].", supplied);
    expect(r.citations.map((c) => c.handle)).toEqual(["S1", "S2"]);
  });
  it("rejects S0 and zero-padded handles", () => {
    expect(checkSentence("x [S0].", supplied).uncited).toBe(true);
    expect(checkSentence("x [S01].", supplied).uncited).toBe(true);
  });
});

describe("level 2", () => {
  it("passes a quote found in a cited chunk after whitespace normalisation", () => {
    const r = checkSentence('It says "keep thirty daily copies" [S1].', supplied);
    expect(r.citations[0]?.level2).toBe("pass");
  });
  it("normalises curly quotes and runs of whitespace", () => {
    const r = checkSentence("It says “keep   thirty\ndaily copies” [S1].", supplied);
    expect(r.citations[0]?.level2).toBe("pass");
  });
  it("fails a quote absent from every cited chunk", () => {
    const r = checkSentence('It says "keep sixty daily copies" [S1].', supplied);
    expect(r.citations[0]?.level2).toBe("fail");
  });
  it("accepts a quote found in any cited chunk of the sentence", () => {
    const r = checkSentence('It says "keep thirty daily copies" [S2][S1].', supplied);
    expect(r.citations.map((c) => c.level2)).toEqual(["pass", "pass"]);
  });
  it("ignores quotes shorter than 12 characters", () => {
    const r = checkSentence('It says "short one" [S1].', supplied);
    expect(r.citations[0]?.level2).toBe("n/a");
  });
  it("checks a quote of exactly 12 characters", () => {
    expect(extractQuotes('a "123456789012" b')).toEqual(["123456789012"]);
    expect(extractQuotes('a "12345678901" b')).toEqual([]);
  });
  it("does not check quotes of a sentence cited only by failed markers", () => {
    const r = checkSentence('It says "keep sixty daily copies" [S9].', supplied);
    expect(r.uncited).toBe(true);
  });
  it("fails when the cited chunk text is unavailable", () => {
    const r = checkSentence('It says "keep thirty daily copies" [S3].', new Map([["S3", null]]));
    expect(r.citations[0]?.level2).toBe("fail");
  });
});

describe("normaliseForQuote", () => {
  it("straightens quotes and collapses whitespace", () => {
    expect(normaliseForQuote("“a”  ‘b’\n c")).toBe("\"a\" 'b' c");
  });
});
