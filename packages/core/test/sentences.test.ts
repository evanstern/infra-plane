import { describe, expect, it } from "vitest";
import { createSentenceSplitter, parseMarkers, splitSentences } from "../src/domain/sentences.js";

describe("parseMarkers", () => {
  it("finds exact [Sn] markers with positions", () => {
    const m = parseMarkers("Backups run nightly [S1] and weekly [S12].");
    expect(m.map((x) => x.handle)).toEqual(["S1", "S12"]);
    expect("Backups run nightly [S1]".slice(m[0]?.start, m[0]?.end)).toBe("[S1]");
  });
  it.each(["[S 1]", "[s1]", "[S]", "[S1", "S1]", "[S1a]", "(S1)", "[[S]1]"])(
    "treats %s as plain text",
    (bad) => {
      expect(parseMarkers(`text ${bad} more`)).toEqual([]);
    },
  );
  it("matches adjacent markers", () => {
    expect(parseMarkers("x [S1][S2]").map((m) => m.handle)).toEqual(["S1", "S2"]);
  });
});

describe("splitSentences", () => {
  it("splits at terminator plus whitespace", () => {
    expect(splitSentences("One [S1]. Two? Three! Four")).toEqual([
      "One [S1].",
      "Two?",
      "Three!",
      "Four",
    ]);
  });
  it("does not split inside numbers or without whitespace", () => {
    expect(splitSentences("Version 3.5 is out. Done")).toEqual(["Version 3.5 is out.", "Done"]);
  });
  it("splits at a blank line without a terminator", () => {
    expect(splitSentences("First para\n\nSecond para")).toEqual(["First para", "Second para"]);
  });
  it("ends list items at the line end", () => {
    expect(splitSentences("- one [S1]\n- two [S2]\n1. three")).toEqual([
      "- one [S1]",
      "- two [S2]",
      "1. three",
    ]);
  });
  it("ends prose before a list", () => {
    expect(splitSentences("Items follow\n- a\n- b")).toEqual(["Items follow", "- a", "- b"]);
  });
  it("keeps a wrapped prose line in one sentence", () => {
    expect(splitSentences("Backups run\nnightly. Next")).toEqual(["Backups run\nnightly.", "Next"]);
  });
});

describe("createSentenceSplitter (streaming)", () => {
  it("holds a sentence until the end is known", () => {
    const s = createSentenceSplitter();
    expect(s.push("Backups run nightly")).toEqual([]);
    expect(s.push(" [S1].")).toEqual([]);
    expect(s.push(" Next")).toEqual(["Backups run nightly [S1]."]);
    expect(s.flush()).toEqual(["Next"]);
  });
  it("gives the same result however the text is chunked", () => {
    const text = "A one. B two?\n\nC three\n- d\n- e [S2]\nFinal bit";
    const whole = splitSentences(text);
    for (const size of [1, 2, 3, 7]) {
      const s = createSentenceSplitter();
      const out: string[] = [];
      for (let i = 0; i < text.length; i += size) out.push(...s.push(text.slice(i, i + size)));
      out.push(...s.flush());
      expect(out).toEqual(whole);
    }
  });
  it("flush on empty returns nothing", () => {
    expect(createSentenceSplitter().flush()).toEqual([]);
  });
});
