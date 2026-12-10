import { describe, expect, it } from "vitest";
import { chunkItem, splitLiveLines, splitWindows } from "../src/domain/chunk.js";

const para = (word: string, n: number) => `${word} `.repeat(n).trim();

describe("splitWindows", () => {
  it("returns short text as one window", () => {
    expect(splitWindows("hello")).toEqual(["hello"]);
  });
  it("makes windows of about 1,200 characters with 200 overlap", () => {
    const text = "a".repeat(3000);
    const w = splitWindows(text);
    expect(w[0]).toHaveLength(1200);
    expect(w[1]?.length).toBe(1200);
    // second window starts 1000 characters in: 200 overlap with the first
    expect(w.length).toBe(3);
    expect(w.join("").length).toBeGreaterThan(3000);
  });
  it("prefers a paragraph boundary in the back half", () => {
    const text = `${"x".repeat(900)}\n\n${"y".repeat(900)}`;
    const w = splitWindows(text);
    expect(w[0]).toBe("x".repeat(900));
  });
  it("falls back to a line boundary", () => {
    const text = `${"x".repeat(900)}\n${"y".repeat(900)}`;
    expect(splitWindows(text)[0]).toBe("x".repeat(900));
  });
  it("ignores a boundary in the front half", () => {
    const text = `${"x".repeat(100)}\n\n${"y".repeat(2000)}`;
    expect(splitWindows(text)[0]?.length).toBeGreaterThan(1100);
  });
});

describe("chunkItem", () => {
  it("keeps at most 3 document chunks, those with the most query words, in document order", () => {
    const blocks = [
      "alpha filler ".repeat(80),
      "beta filler ".repeat(80),
      "gamma tango foxtrot ".repeat(60),
      "delta tango filler ".repeat(60),
      "epsilon filler ".repeat(80),
    ];
    const text = blocks.map((b) => b.trim()).join("\n\n");
    const out = chunkItem({ content: text, kind: "document" }, "tango foxtrot");
    expect(out.length).toBeLessThanOrEqual(3);
    expect(out.some((c) => c.includes("foxtrot"))).toBe(true);
    const idx = out.map((c) => text.indexOf(c.slice(0, 40)));
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
  });
  it("does not cap or split live items except on whole lines", () => {
    const rows = Array.from(
      { length: 100 },
      (_, i) => `vm-${i} | node-a | running | ${para("x", 20)}`,
    );
    const out = chunkItem({ content: rows.join("\n"), kind: "live" }, "vms");
    expect(out.length).toBeGreaterThan(3);
    expect(out.join("\n")).toBe(rows.join("\n"));
    for (const c of out) for (const line of c.split("\n")) expect(rows).toContain(line);
    for (const c of out) expect(c.length).toBeLessThanOrEqual(1200);
  });
  it("keeps one over-long live line whole", () => {
    const long = "z".repeat(3000);
    expect(splitLiveLines(`a\n${long}\nb`)).toEqual(["a", long, "b"]);
  });
  it("returns nothing for empty content", () => {
    expect(chunkItem({ content: "", kind: "document" }, "q")).toEqual([]);
  });
});
