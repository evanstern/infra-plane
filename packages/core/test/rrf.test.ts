import { describe, expect, it } from "vitest";
import { fuseRankings, RRF_K } from "../src/domain/rrf.js";

const hits = (...ids: string[]) => ids.map((id, i) => ({ id, rank: i + 1 }));

describe("fuseRankings", () => {
  it("uses k = 60", () => expect(RRF_K).toBe(60));
  it("scores 1 / (60 + rank)", () => {
    const out = fuseRankings([{ source: "a", hits: hits("x", "y") }]);
    expect(out[0]?.score).toBeCloseTo(1 / 61, 12);
    expect(out[1]?.score).toBeCloseTo(1 / 62, 12);
  });
  it("interleaves sources by rank, ignoring any other score", () => {
    const out = fuseRankings([
      { source: "a", hits: hits("a1", "a2", "a3") },
      { source: "b", hits: hits("b1", "b2") },
    ]);
    expect(out.map((h) => `${h.source}:${h.id}`)).toEqual(["a:a1", "b:b1", "a:a2", "b:b2", "a:a3"]);
  });
  it("sums contributions when the same source and id appear in two lists", () => {
    const out = fuseRankings([
      { source: "a", hits: hits("x", "y") },
      { source: "a", hits: hits("y") },
    ]);
    expect(out[0]?.id).toBe("y");
    expect(out[0]?.score).toBeCloseTo(1 / 62 + 1 / 61, 12);
  });
  it("keeps same ids from different sources apart", () => {
    const out = fuseRankings([
      { source: "a", hits: hits("x") },
      { source: "b", hits: hits("x") },
    ]);
    expect(out.map((h) => h.source)).toEqual(["a", "b"]);
  });
  it("returns nothing for no input or empty lists", () => {
    expect(fuseRankings([])).toEqual([]);
    expect(fuseRankings([{ source: "a", hits: [] }])).toEqual([]);
  });
});
