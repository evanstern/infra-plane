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

  describe("live reservation (spec 021)", () => {
    type Kind = "document" | "live";
    const chunk = (kind: Kind, i: number) => ({ kind, text: `${kind}${i}` });
    const isLive = (n: { kind: Kind }) => n.kind === "live";
    const texts = (xs: readonly { text: string }[]) => xs.map((x) => x.text);
    const docs = (n: number) => Array.from({ length: n }, (_, i) => chunk("document", i));
    const lives = (n: number) => Array.from({ length: n }, (_, i) => chunk("live", i));

    it("gives live chunks ranked last a handle when documents fill the budget (scenario 1)", () => {
      const r = allocateHandles({
        lastHandle: 0,
        carried: [],
        newChunks: [...docs(20), ...lives(3)],
        isLive,
      });
      expect(r.added.filter(isLive)).toHaveLength(3);
      expect(r.added.filter((a) => !isLive(a))).toHaveLength(13);
      expect(r.added).toHaveLength(16);
      expect(r.skipped).toHaveLength(7);
      expect(r.skipped.every((s) => !isLive(s))).toBe(true);
    });
    it("reserves at most 4 live slots; documents fill the rest in rank order (scenario 2)", () => {
      const r = allocateHandles({
        lastHandle: 0,
        carried: [],
        newChunks: [...docs(20), ...lives(6)],
        isLive,
      });
      expect(r.added.filter(isLive).map((a) => a.text)).toEqual([
        "live0",
        "live1",
        "live2",
        "live3",
      ]);
      expect(texts(r.added.filter((a) => !isLive(a)))).toEqual(
        docs(12).map((d) => d.text),
      );
      expect(texts(r.skipped.filter(isLive))).toEqual(["live4", "live5"]);
    });
    it("equals rank-order allocation when live chunks already rank inside the budget (scenario 3)", () => {
      const input = [...docs(2), ...lives(3), ...docs(20)];
      const withLive = allocateHandles({ lastHandle: 0, carried: [], newChunks: input, isLive });
      const plain = allocateHandles({ lastHandle: 0, carried: [], newChunks: input });
      expect(withLive.added).toEqual(plain.added);
      expect(withLive.skipped).toEqual(plain.skipped);
    });
    it("gives live chunks all the room there is when carried chunks leave less than 4 (scenario 4)", () => {
      const r = allocateHandles({
        lastHandle: 12,
        carried: carried(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13),
        newChunks: [...docs(5), ...lives(5)],
        isLive,
      });
      // 16 - 12 kept carried = 4 slots, all live, in rank order.
      expect(texts(r.added)).toEqual(["live0", "live1", "live2", "live3"]);
      expect(texts(r.skipped)).toEqual([...docs(5), ...lives(5).slice(4)].map((x) => x.text));
    });
    it("numbers handles in input rank order (scenario 5)", () => {
      const r = allocateHandles({
        lastHandle: 3,
        carried: [],
        newChunks: [...docs(20), ...lives(2)],
        isLive,
      });
      expect(r.added.map((a) => a.handle)).toEqual(
        Array.from({ length: 16 }, (_, i) => `S${i + 4}`),
      );
      const order = texts(r.added);
      expect(order.slice(-2)).toEqual(["live0", "live1"]);
      expect(order.slice(0, 14)).toEqual(docs(14).map((d) => d.text));
      expect(r.lastHandle).toBe(19);
    });
  });
});
