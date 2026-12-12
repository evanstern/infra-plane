import { describe, expect, it } from "vitest";
import {
  createSentenceSplitter,
  isHeadingLine,
  parseDisagreements,
  parseInferred,
  parseMarkers,
  splitSentences,
  stripHeading,
} from "../src/domain/sentences.js";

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

describe("markers written after the terminator", () => {
  it("belong to the previous sentence", () => {
    expect(splitSentences("Claim. [S1] Next. [S2][S3] Last")).toEqual([
      "Claim. [S1]",
      "Next. [S2] [S3]",
      "Last",
    ]);
  });
  it("attach when no whitespace separates them from the terminator", () => {
    expect(splitSentences("Claim.[S1] Next.[S2] Last")).toEqual([
      "Claim.[S1]",
      "Next.[S2]",
      "Last",
    ]);
  });
  it("attach across a line break and a question mark", () => {
    expect(splitSentences("Is it up? [S1]\nYes! [S2]\n\nDone")).toEqual([
      "Is it up? [S1]",
      "Yes! [S2]",
      "Done",
    ]);
  });
  it("leave a malformed bracket form with the next sentence", () => {
    expect(splitSentences("Claim. [S 1] Next. [s2] Last")).toEqual([
      "Claim.",
      "[S 1] Next.",
      "[s2] Last",
    ]);
  });
  it("keep a leading marker on the first sentence of the stream", () => {
    expect(splitSentences("[S1] First. Second")).toEqual(["[S1] First.", "Second"]);
  });
  it("hold a finished sentence until a later chunk shows no marker is coming", () => {
    const s = createSentenceSplitter();
    expect(s.push("Claim.")).toEqual([]);
    expect(s.push(" ")).toEqual([]);
    expect(s.push("[")).toEqual([]);
    expect(s.push("S1")).toEqual([]);
    expect(s.push("] Next")).toEqual(["Claim. [S1]"]);
    expect(s.push(". More")).toEqual(["Next."]);
    expect(s.flush()).toEqual(["More"]);
  });
  it("release the held sentence at the end of the stream", () => {
    const s = createSentenceSplitter();
    expect(s.push("Claim. [S")).toEqual([]);
    expect(s.flush()).toEqual(["Claim.", "[S"]);
    const t = createSentenceSplitter();
    expect(t.push("Claim. ")).toEqual([]);
    expect(t.flush()).toEqual(["Claim."]);
  });
  it("gives the same result however the text is chunked", () => {
    const text = "Claim. [S1] Next. [S2][S3] Odd. [S 1] Raw.[S4] Q? [S5]\n- a [S6]\n- b. [S7]\nEnd";
    const whole = splitSentences(text);
    expect(whole[0]).toBe("Claim. [S1]");
    for (const size of [1, 2, 3, 7]) {
      const s = createSentenceSplitter();
      const out: string[] = [];
      for (let i = 0; i < text.length; i += size) out.push(...s.push(text.slice(i, i + size)));
      out.push(...s.flush());
      expect(out).toEqual(whole);
    }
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

describe("headings and abbreviations (spec 016)", () => {
  it("ends a markdown heading at its newline without a blank line", () => {
    expect(splitSentences("## Backups\nBackups run nightly [S1].")).toEqual([
      "## Backups",
      "Backups run nightly [S1].",
    ]);
  });
  it("ends a bold heading at its newline", () => {
    expect(splitSentences("**Backups:**\nBackups run nightly [S1].")).toEqual([
      "**Backups:**",
      "Backups run nightly [S1].",
    ]);
  });
  it("does not release a heading before its line ends", () => {
    const s = createSentenceSplitter();
    expect(s.push("## Back")).toEqual([]);
    expect(s.push("ups")).toEqual([]);
    expect(s.push("\nBackups run")).toEqual(["## Backups"]);
    expect(s.push(" nightly [S1]. ")).toEqual([]);
    expect(s.flush()).toEqual(["Backups run nightly [S1]."]);
  });
  it("leaves a marker on the line after a heading with the next sentence", () => {
    expect(splitSentences("## Backups\n[S1] Backups run nightly.")).toEqual([
      "## Backups",
      "[S1] Backups run nightly.",
    ]);
  });
  it("treats a heading that carries a marker as an ordinary sentence", () => {
    expect(splitSentences("## Backups [S1]\nBackups run nightly [S1].")).toEqual([
      "## Backups [S1]",
      "Backups run nightly [S1].",
    ]);
  });
  it.each(["e.g.", "i.e.", "cf.", "vs.", "E.G.", "Vs."])("does not split after %s", (abbr) => {
    expect(splitSentences(`Use a tool, ${abbr} restic, for backups [S1]. Next one.`)).toEqual([
      `Use a tool, ${abbr} restic, for backups [S1].`,
      "Next one.",
    ]);
  });
});

describe("isHeadingLine and stripHeading", () => {
  it.each([
    "## Backups",
    "# A",
    "###### Deep",
    "**Backups**",
    "**Backups:**",
    "**Backups**:",
    "__Backups__",
    "  ## Indented  ",
  ])("detects %s", (line) => {
    expect(isHeadingLine(line)).toBe(true);
  });
  it.each([
    "####### Seven",
    "#NoSpace",
    "**Nightly** backups run.",
    "**A** b. **C**",
    "## Backups [S1]",
    "**Backups** [S1]",
    "Plain sentence.",
    "",
  ])("rejects %s", (line) => {
    expect(isHeadingLine(line)).toBe(false);
  });
  it("strips the heading markers", () => {
    expect(stripHeading("## Backups")).toBe("Backups");
    expect(stripHeading("**Backups:**")).toBe("Backups:");
    expect(stripHeading("__Backups__")).toBe("Backups");
    expect(stripHeading("###  Backups  ")).toBe("Backups");
  });
});

describe("spec 069 markers", () => {
  it("finds exactly [inferred] and [Sa differs Sb]", () => {
    expect(parseInferred("So it follows [S1] [inferred].")).toEqual([19]);
    expect(parseDisagreements("Two views [S2 differs S5].")).toEqual([
      { a: "S2", b: "S5", start: 10, end: 25 },
    ]);
  });
  it.each(["[Inferred]", "[inferred ]", "[ inferred]", "[inferred", "(inferred)"])(
    "treats %s as plain text for inference",
    (bad) => {
      expect(parseInferred(`text ${bad} more`)).toEqual([]);
    },
  );
  it.each([
    "[S2 differs S]",
    "[S2 Differs S5]",
    "[S2  differs S5]",
    "[s2 differs s5]",
    "[S2 differs S5",
    "[S2 vs S5]",
    "[S2 differs S5a]",
  ])("treats %s as plain text for disagreement", (bad) => {
    expect(parseDisagreements(`text ${bad} more`)).toEqual([]);
  });
  it("keeps both markers with the sentence they trail", () => {
    expect(splitSentences("It follows [S1]. [inferred] Next one.")).toEqual([
      "It follows [S1]. [inferred]",
      "Next one.",
    ]);
    expect(splitSentences("A says x, B says y. [S1 differs S2] Next one.")).toEqual([
      "A says x, B says y. [S1 differs S2]",
      "Next one.",
    ]);
  });
  it("waits for a marker split across chunks", () => {
    const sp = createSentenceSplitter();
    const out: string[] = [];
    for (const d of ["It follows [S1]. [infe", "rred] Next", " one. [S1 diff", "ers S2] End."]) {
      out.push(...sp.push(d));
    }
    out.push(...sp.flush());
    expect(out).toEqual(["It follows [S1]. [inferred]", "Next one. [S1 differs S2]", "End."]);
  });
  it("leaves a near-miss bracket alone when it turns out to be text", () => {
    expect(splitSentences("Done. [Inferred] Next.")).toEqual(["Done.", "[Inferred] Next."]);
  });
});
