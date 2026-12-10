import { describe, expect, it } from "vitest";
import { allocateHandles } from "../src/domain/handles.js";

const carried = (...n: number[]) => n.map((i) => ({ handle: `S${i}` }));
const fresh = (n: number) => Array.from({ length: n }, (_, i) => ({ text: `c${i}` }));

describe("allocateHandles", () => {
  it("starts at S1 on a new conversation", () => {
    const r = allocateHandles({ lastHandle: 0, carried: [], newChunks: fresh(3) });
    expect(r.added.map((a) => a.handle)).toEqual(["S1", "S2", "S3"]);
    expect(r.lastHandle).toBe(3);
  });
  it("continues from lastHandle and never reuses a number", () => {
    const r = allocateHandles({ lastHandle: 7, carried: carried(2, 5), newChunks: fresh(2) });
    expect(r.carried.map((c) => c.handle)).toEqual(["S2", "S5"]);
    expect(r.added.map((a) => a.handle)).toEqual(["S8", "S9"]);
    expect(r.lastHandle).toBe(9);
  });
  it("caps a turn at 16 chunks, carried included", () => {
    const r = allocateHandles({
      lastHandle: 10,
      carried: carried(1, 2, 3, 4),
      newChunks: fresh(20),
    });
    expect(r.carried.length + r.added.length).toBe(16);
    expect(r.added).toHaveLength(12);
    expect(r.skipped).toHaveLength(8);
    expect(r.lastHandle).toBe(22);
  });
  it("drops the oldest carried chunks beyond 12, leaving at least 4 slots", () => {
    const all = carried(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14);
    const r = allocateHandles({ lastHandle: 14, carried: all, newChunks: fresh(10) });
    expect(r.dropped.map((c) => c.handle)).toEqual(["S1", "S2"]);
    expect(r.carried).toHaveLength(12);
    expect(r.added.map((a) => a.handle)).toEqual(["S15", "S16", "S17", "S18"]);
  });
  it("keeps dropped handles reserved: new numbers start after lastHandle", () => {
    const r = allocateHandles({
      lastHandle: 14,
      carried: carried(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13),
      newChunks: fresh(1),
    });
    expect(r.added[0]?.handle).toBe("S15");
    expect(r.dropped.map((d) => d.handle)).toEqual(["S1"]);
  });
  it("orders carried by handle number, not input order", () => {
    const r = allocateHandles({ lastHandle: 10, carried: carried(10, 9, 2), newChunks: [] });
    expect(r.carried.map((c) => c.handle)).toEqual(["S2", "S9", "S10"]);
  });
  it("adds nothing when there are no new chunks", () => {
    const r = allocateHandles({ lastHandle: 4, carried: [], newChunks: [] });
    expect(r.added).toEqual([]);
    expect(r.lastHandle).toBe(4);
  });
});
