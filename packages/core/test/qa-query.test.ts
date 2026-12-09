import { describe, expect, it } from "vitest";
import { createFetchCache, runQuery, TOP_FETCH } from "../src/app/qa-query.js";
import { createStubSource } from "./support/stub-source.js";

const clock = () => new Date();
const opts = (sources: ReturnType<typeof createStubSource>[], deadlineMs = 200) => ({
  sources,
  deadlineMs,
  clock,
  cache: createFetchCache(clock),
});

describe("runQuery", () => {
  it("asks every source in parallel and fuses their ranks", async () => {
    const a = createStubSource({
      name: "docs",
      items: [
        { id: "a1", content: "backup nightly" },
        { id: "a2", content: "backup weekly" },
      ],
      hitIds: ["a1", "a2"],
    });
    const b = createStubSource({
      name: "live",
      kind: "live",
      items: [{ id: "b1", content: "backup vm" }],
      hitIds: ["b1"],
    });
    a.delayMs = 60;
    b.delayMs = 60;
    const t0 = Date.now();
    const out = await runQuery(opts([a, b]), "backup");
    // Two searches then two rounds of fetch, each 60 ms in parallel: well under serial time.
    expect(Date.now() - t0).toBeLessThan(60 * 5);
    expect(out.routed).toEqual(["docs", "live"]);
    expect(out.hitCount).toBe(3);
    // RRF: rank-1 hits of both sources tie on score; the earlier list wins, then rank-2.
    expect(out.chunks.map((c) => `${c.source}/${c.itemId}`)).toEqual([
      "docs/a1",
      "live/b1",
      "docs/a2",
    ]);
    expect(out.timedOut).toEqual([]);
    expect(out.failed).toEqual([]);
  });

  it("fetches only the top 8 fused hits", async () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ id: `d${i}`, content: `topic ${i}` }));
    const s = createStubSource({ name: "docs", items, hitIds: items.map((i) => i.id) });
    const out = await runQuery(opts([s]), "topic");
    expect(s.calls.fetch).toBe(TOP_FETCH);
    expect(out.chunks.map((c) => c.itemId)).toEqual(items.slice(0, TOP_FETCH).map((i) => i.id));
  });

  it("keeps the three best chunks of a document and splits live items by whole lines", async () => {
    const long = Array.from({ length: 12 }, (_, i) => `paragraph ${i} ${"x".repeat(1100)}`).join(
      "\n\n",
    );
    const rows = Array.from({ length: 100 }, (_, i) => `vm-${i} running node-a ${"y".repeat(60)}`);
    const doc = createStubSource({ name: "docs", items: [{ id: "big", content: long }] });
    const live = createStubSource({
      name: "live",
      kind: "live",
      items: [{ id: "inv", content: rows.join("\n") }],
      hitIds: ["inv"],
    });
    const out = await runQuery(opts([doc, live]), "paragraph");
    expect(out.chunks.filter((c) => c.itemId === "big")).toHaveLength(3);
    const liveChunks = out.chunks.filter((c) => c.itemId === "inv");
    expect(liveChunks.length).toBeGreaterThan(3);
    expect(liveChunks.flatMap((c) => c.text.split("\n"))).toEqual(rows);
  });

  it("abandons a slow source within 200 ms of its deadline and names it", async () => {
    const fast = createStubSource({ name: "docs", items: [{ id: "a", content: "fact here" }] });
    const slow = createStubSource({ name: "slow", items: [{ id: "s", content: "fact slow" }] });
    slow.delayMs = 5000;
    const t0 = Date.now();
    const out = await runQuery(opts([fast, slow], 100), "fact");
    const took = Date.now() - t0;
    expect(took).toBeGreaterThanOrEqual(95);
    expect(took).toBeLessThan(100 + 200);
    expect(out.timedOut).toEqual(["slow"]);
    expect(out.failed).toEqual([]);
    expect(out.chunks.map((c) => c.source)).toEqual(["docs"]);
  });

  it("names a source that throws as failed, apart from one that timed out", async () => {
    const ok = createStubSource({ name: "docs", items: [{ id: "a", content: "fact" }] });
    const down = createStubSource({ name: "down", items: [] });
    down.down = true;
    const out = await runQuery(opts([ok, down]), "fact");
    expect(out.failed).toEqual(["down"]);
    expect(out.timedOut).toEqual([]);
    expect(out.chunks).toHaveLength(1);
  });

  it("names a source whose fetch times out and still uses its other answers", async () => {
    const s = createStubSource({ name: "docs", items: [{ id: "a", content: "fact" }] });
    let first = true;
    const orig = s.fetch.bind(s);
    s.fetch = async (id, d) => {
      if (first) {
        first = false;
        return new Promise(() => undefined);
      }
      return orig(id, d);
    };
    const out = await runQuery(opts([s], 50), "fact");
    expect(out.timedOut).toEqual(["docs"]);
    expect(out.chunks).toEqual([]);
  });

  it("caches indexed items for ten minutes and never caches live items", async () => {
    let now = Date.parse("2026-01-01T00:00:00Z");
    const tick = () => new Date(now);
    const doc = createStubSource({ name: "docs", items: [{ id: "a", content: "fact" }] });
    const live = createStubSource({
      name: "live",
      kind: "live",
      items: [{ id: "l", content: "fact live" }],
    });
    const o = { sources: [doc, live], deadlineMs: 200, clock: tick, cache: createFetchCache(tick) };
    await runQuery(o, "fact");
    await runQuery(o, "fact");
    expect(doc.calls.fetch).toBe(1);
    expect(live.calls.fetch).toBe(2);
    now += 10 * 60_000 + 1;
    await runQuery(o, "fact");
    expect(doc.calls.fetch).toBe(2);
    expect(live.calls.fetch).toBe(3);
  });

  it("returns nothing, quickly, when no source has a hit", async () => {
    const s = createStubSource({ name: "docs", items: [{ id: "a", content: "fact" }] });
    const out = await runQuery(opts([s]), "unrelated");
    expect(out.hitCount).toBe(0);
    expect(out.chunks).toEqual([]);
    expect(s.calls.fetch).toBe(0);
  });
});
