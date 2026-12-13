import { describe, expect, it } from "vitest";
import {
  createFetchCache,
  MAX_ENTITY_NAMES,
  matchEntityNames,
  runQuery,
  TOP_FETCH,
} from "../src/app/qa-query.js";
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

describe("matchEntityNames (spec 091)", () => {
  it("matches whole words, ignoring case, and returns the name as listed", () => {
    expect(matchEntityNames("what is Demo-Web doing", ["demo-web", "demo-db"])).toEqual([
      "demo-web",
    ]);
    expect(matchEntityNames("the webhook is down", ["web"])).toEqual([]);
    expect(matchEntityNames("is web up?", ["web"])).toEqual(["web"]);
  });

  it("takes the longest name first, so web-1 does not also count web", () => {
    expect(matchEntityNames("status of web-1", ["web", "web-1"])).toEqual(["web-1"]);
    expect(matchEntityNames("web-1 and web", ["web", "web-1"])).toEqual(["web-1", "web"]);
  });

  it("caps at three names and ignores names shorter than three characters", () => {
    const names = ["alpha", "bravo", "charlie", "delta"];
    expect(matchEntityNames("alpha bravo charlie delta", names)).toHaveLength(MAX_ENTITY_NAMES);
    expect(matchEntityNames("db and x1 and ab", ["db", "x1", "ab"])).toEqual([]);
  });

  it("matches regex characters literally and counts a repeated name once", () => {
    expect(matchEntityNames("is a.b up", ["a.b"])).toEqual(["a.b"]);
    expect(matchEntityNames("is axb up", ["a.b"])).toEqual([]);
    expect(matchEntityNames("c++ tools", ["c++"])).toEqual(["c++"]);
    expect(matchEntityNames("is nas1 up", ["nas1", "NAS1", "nas1"])).toEqual(["nas1"]);
  });
});

describe("runQuery with entity names (spec 091)", () => {
  // A source that ranks by shared words: noise shares the common words, entity notes only the name.
  const noise = Array.from({ length: 10 }, (_, i) => ({
    id: `noise${i}`,
    content: `what do the notes say about project ${i} and what is it doing now`,
  }));
  const entity = [
    { id: "ent1", content: "zebra-vm was migrated last week" },
    { id: "ent2", content: "zebra-vm has a nightly backup" },
  ];
  const question = "what do the notes say about zebra-vm, and what is it doing now?";
  const rankByWords = (items: readonly { id: string; content: string }[]) => {
    const s = createStubSource({ name: "docs", items });
    const search = s.search.bind(s);
    s.search = async (q, d) => {
      const hits = await search(q, d);
      const words = new Set(q.toLowerCase().match(/[\p{L}\p{N}-]+/gu) ?? []);
      const score = (id: string) =>
        (
          items
            .find((i) => i.id === id)
            ?.content.toLowerCase()
            .match(/[\p{L}\p{N}-]+/gu) ?? []
        ).filter((w) => words.has(w)).length;
      return hits.sort((a, b) => score(b.id) - score(a.id)).map((h, i) => ({ ...h, rank: i + 1 }));
    };
    return s;
  };

  it("misses the entity notes without names and reaches them with the name", async () => {
    const without = await runQuery(opts([rankByWords([...noise, ...entity])]), question);
    expect(without.chunks.some((c) => c.itemId.startsWith("ent"))).toBe(false);
    const withName = await runQuery(
      { ...opts([rankByWords([...noise, ...entity])]), entityNames: ["zebra-vm", "other"] },
      question,
    );
    const ids = withName.chunks.map((c) => c.itemId);
    expect(ids).toContain("ent1");
    expect(ids).toContain("ent2");
    expect(ids.length).toBeLessThanOrEqual(TOP_FETCH);
  });

  it("searches once per source when no name matches", async () => {
    const s = rankByWords([...noise, ...entity]);
    await runQuery({ ...opts([s]), entityNames: ["unrelated"] }, question);
    expect(s.calls.search).toBe(1);
  });

  it("fetches a hit found by several searches once", async () => {
    const s = createStubSource({
      name: "docs",
      items: [{ id: "both", content: "zebra-vm notes about things" }],
    });
    const out = await runQuery({ ...opts([s]), entityNames: ["zebra-vm"] }, "notes zebra-vm");
    expect(s.calls.search).toBe(2);
    expect(s.calls.fetch).toBe(1);
    expect(out.chunks.map((c) => c.itemId)).toEqual(["both"]);
  });

  it("does not count an entity search that finds nothing new twice", async () => {
    const a = createStubSource({
      name: "history",
      items: [{ id: "h1", content: "x" }],
      hitIds: ["h1"],
    });
    const b = createStubSource({
      name: "docs",
      items: [{ id: "d1", content: "restart zebra-vm" }],
      hitIds: ["d1"],
    });
    // Both sources rank at 1; history would double its score if its repeat counted.
    const out = await runQuery(
      { ...opts([b, a]), entityNames: ["zebra-vm"] },
      "how do I restart zebra-vm",
    );
    expect(out.chunks.map((c) => c.itemId)).toEqual(["d1", "h1"]);
    const out2 = await runQuery(opts([b, a]), "how do I restart zebra-vm");
    expect(out2.chunks.map((c) => c.itemId)).toEqual(out.chunks.map((c) => c.itemId));
  });

  it("counts a failed or slow entity search against its source", async () => {
    const down = createStubSource({ name: "docs", items: [{ id: "a", content: "zebra-vm" }] });
    const search = down.search.bind(down);
    down.search = async (q, d) => {
      if (q === "zebra-vm") throw new Error("boom");
      return search(q, d);
    };
    const failedOut = await runQuery({ ...opts([down]), entityNames: ["zebra-vm"] }, "zebra-vm?");
    expect(failedOut.failed).toEqual(["docs"]);
    expect(failedOut.chunks.map((c) => c.itemId)).toEqual(["a"]);

    const slow = createStubSource({ name: "docs", items: [{ id: "a", content: "zebra-vm" }] });
    const slowSearch = slow.search.bind(slow);
    slow.search = async (q, d) => {
      if (q === "zebra-vm") await new Promise((r) => setTimeout(r, 100));
      return slowSearch(q, d);
    };
    const slowOut = await runQuery(
      { ...opts([slow], 20), entityNames: ["zebra-vm"] },
      "about zebra-vm?",
    );
    expect(slowOut.timedOut).toEqual(["docs"]);
  });
});
