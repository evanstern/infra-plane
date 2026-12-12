import { describe, expect, it } from "vitest";
import { unifiedDiff, unifiedFileDiff } from "../src/index.js";

describe("unifiedFileDiff", () => {
  it("is empty for equal text", () => {
    expect(unifiedFileDiff("a.yaml", "x\ny\n", "x\ny\n")).toBe("");
  });

  it("shows a changed line with context and hunk numbers", () => {
    const before = "a\nb\nc\nd\ne\nf\ng\nh\n";
    const after = "a\nb\nc\nD\ne\nf\ng\nh\n";
    expect(unifiedFileDiff("f", before, after)).toBe(
      [
        "--- a/f",
        "+++ b/f",
        "@@ -1,7 +1,7 @@",
        " a",
        " b",
        " c",
        "-d",
        "+D",
        " e",
        " f",
        " g",
      ].join("\n"),
    );
  });

  it("shows an added file against /dev/null and a removed one the other way", () => {
    expect(unifiedFileDiff("n", null, "x\n")).toBe(
      ["--- /dev/null", "+++ b/n", "@@ -1,0 +1,1 @@", "+x"].join("\n"),
    );
    expect(unifiedFileDiff("n", "x\n", null)).toContain("+++ /dev/null");
  });

  it("handles inserts and deletes in the middle", () => {
    const d = unifiedFileDiff("f", "1\n2\n3\n", "1\n3\n4\n", 0);
    expect(d.split("\n").filter((l) => /^[+-][^+-]/.test(l))).toEqual(["-2", "+4"]);
  });
});

describe("unifiedDiff", () => {
  it("joins the changed files by path and skips unchanged ones", () => {
    const d = unifiedDiff(
      [
        { path: "a", content: "1\n" },
        { path: "b", content: "same\n" },
      ],
      [
        { path: "a", content: "2\n" },
        { path: "b", content: "same\n" },
        { path: "c", content: "new\n" },
      ],
    );
    expect(d).toContain("--- a/a");
    expect(d).toContain("+++ b/c");
    expect(d).not.toContain("b/b");
  });
});
