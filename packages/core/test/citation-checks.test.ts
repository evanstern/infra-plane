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

describe("spec 069 markers", () => {
  it("strips [inferred], keeps citations, and does not flag an owned inference uncited", () => {
    const r = checkSentence("So it runs on Sunday [S2] [inferred].", supplied);
    expect(r.text).toBe("So it runs on Sunday [S2].");
    expect(r.inferred).toBe(true);
    expect(r.uncited).toBe(false);
    const bare = checkSentence("So it runs on Sunday [inferred].", supplied);
    expect(bare.inferred).toBe(true);
    expect(bare.uncited).toBe(false);
    expect(bare.citations).toEqual([]);
  });
  it("leaves near-miss forms as text and still flags the sentence uncited", () => {
    const r = checkSentence("It runs on Sunday [Inferred].", supplied);
    expect(r.text).toBe("It runs on Sunday [Inferred].");
    expect(r.inferred).toBe(false);
    expect(r.uncited).toBe(true);
  });
  it("accepts a disagreement whose handles were both supplied and cites both", () => {
    const r = checkSentence("One says A, the other B [S1 differs S2].", supplied);
    expect(r.disagreement).toEqual({ a: "S1", b: "S2" });
    expect(r.text).toBe("One says A, the other B. [S1] [S2]");
    expect(r.citations.map((c) => c.handle)).toEqual(["S1", "S2"]);
    expect(r.droppedMarkers).toBe(0);
  });
  it("does not duplicate a marker already in the text", () => {
    const r = checkSentence("A [S1] says x, B [S2] says y [S1 differs S2].", supplied);
    expect(r.text).toBe("A [S1] says x, B [S2] says y.");
  });
  it("drops and counts a disagreement marker with an unsupplied or repeated handle", () => {
    const missing = checkSentence("Views differ [S1 differs S9].", supplied);
    expect(missing.disagreement).toBeNull();
    expect(missing.droppedMarkers).toBe(1);
    expect(missing.text).toBe("Views differ.");
    expect(missing.uncited).toBe(true);
    const same = checkSentence("Views differ [S1 differs S1].", supplied);
    expect(same.disagreement).toBeNull();
    expect(same.droppedMarkers).toBe(1);
  });
});
