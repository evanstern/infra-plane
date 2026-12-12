// Spec 082 D1, D2, D4, D5: the engine registry, the observing decorator, the record ring, the
// citations count and the detail read, over the real Q&A path with stub sources.
import { describe, expect, it } from "vitest";
import { observeSource } from "../src/app/engines/observe.js";
import { createEngineCallLog, ENGINE_CALL_RING } from "../src/app/engines/records.js";
import { createContextEngineService } from "../src/app/engines/service.js";
import { CHUNK_SIZE } from "../src/domain/chunk.js";
import { PortError } from "../src/ports/errors.js";
import { createMiniStore } from "./support/mini-store.js";
import { ask, makeQa, readAnswer } from "./support/qa-harness.js";
import { createStubSource } from "./support/stub-source.js";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const docsItems = [
  { id: "runbook", title: "Backup runbook", content: "Backups run nightly at 02:00." },
];

const setup = (over: { deadlineMs?: number } = {}) => {
  const store = createMiniStore();
  let now = NOW;
  const clock = () => new Date(now);
  const docs = createStubSource({ name: "docs", items: docsItems });
  const notes = createStubSource({
    name: "notes",
    personal: true,
    items: [{ id: "n1", title: "Spare disk", content: "The spare disk is in the blue box." }],
  });
  const live = createStubSource({
    name: "hypervisor",
    kind: "live",
    items: [{ id: "inventory", title: "Inventory", content: "vm-1 running" }],
    hitIds: [],
  });
  const service = createContextEngineService({
    store,
    clock,
    engines: [
      { name: "docs", adapter: "akashic", port: docs },
      { name: "notes", adapter: "source-mcp", port: notes },
    ],
    searchDeadlineMs: over.deadlineMs ?? 200,
  });
  return {
    store,
    docs,
    notes,
    live,
    service,
    advance: (ms: number) => {
      now += ms;
    },
    clock,
  };
};

const flush = () => new Promise<void>((r) => setTimeout(r, 20));

describe("the engine registry", () => {
  it("registers only the engines it is given and observes only those", () => {
    const { service, docs, live } = setup();
    expect(service.names()).toEqual(["docs", "notes"]);
    expect(service.observe(docs)).not.toBe(docs);
    // a built-in source is returned untouched, so it is never recorded
    expect(service.observe(live)).toBe(live);
  });

  it("lists every engine with its adapter, even before any search", async () => {
    const { service } = setup();
    const list = await service.list();
    expect(list.adapters).toBe(2);
    expect(list.engines.map((e) => [e.name, e.adapter, e.state, e.personal])).toEqual([
      ["docs", "akashic", "not-searched", false],
      ["notes", "source-mcp", "not-searched", true],
    ]);
    expect(list.engines[0]).toMatchObject({
      lastSearch: null,
      needsYou: 0,
      citations: { count: 0, answersCiting: 0, answers: 0 },
    });
  });

  it("counts two instances of one adapter as two engines", async () => {
    const store = createMiniStore();
    const a = createStubSource({ name: "notes-a", items: [] });
    const b = createStubSource({ name: "notes-b", items: [] });
    const service = createContextEngineService({
      store,
      clock: () => new Date(NOW),
      engines: [
        { name: "notes-a", adapter: "source-mcp", port: a },
        { name: "notes-b", adapter: "source-mcp", port: b },
      ],
      searchDeadlineMs: 200,
    });
    const list = await service.list();
    expect(list.engines).toHaveLength(2);
    expect(list.adapters).toBe(1);
  });

  it("returns null for a name no engine has", async () => {
    expect(await setup().service.get("nope")).toBeNull();
  });
});

describe("the observing decorator", () => {
  it("records a search, a fetch and a version check", async () => {
    const { service, docs, store, clock } = setup();
    const port = service.observe(docs);
    const deadline = new Date(NOW + 1000);
    const hits = await port.search("backups", deadline);
    const item = await port.fetch("runbook", deadline);
    await port.currentVersion(item?.ref as never, deadline);
    await flush();
    const calls = await createEngineCallLog(store).recent("docs", new Date(NOW - 1000));
    expect(calls.map((c) => [c.op, c.outcome]).sort()).toEqual([
      ["fetch", "ok"],
      ["search", "ok"],
      ["version", "ok"],
    ]);
    expect(calls.find((c) => c.op === "search")).toMatchObject({
      hits: hits.length,
      error: null,
      engine: "docs",
      at: clock().toISOString(),
    });
  });

  it("records a failure with a short code and no message text", async () => {
    const { service, docs, store } = setup();
    docs.down = true;
    await expect(
      service.observe(docs).search("backups", new Date(NOW + 1000)),
    ).rejects.toBeInstanceOf(PortError);
    await flush();
    const [call] = await createEngineCallLog(store).recent("docs", new Date(NOW - 1000));
    expect(call).toMatchObject({ outcome: "failed", error: "unreachable", hits: null });
    expect(JSON.stringify(call)).not.toContain("down");
  });

  it("records timed-out when the engine misses its deadline, and does not wait for it", async () => {
    const { docs, store } = setup();
    const service = createContextEngineService({
      store,
      clock: () => new Date(),
      engines: [{ name: "docs", adapter: "akashic", port: docs }],
      searchDeadlineMs: 200,
    });
    docs.delayMs = 500;
    const started = Date.now();
    await expect(
      service.observe(docs).search("backups", new Date(Date.now() + 30)),
    ).rejects.toBeDefined();
    expect(Date.now() - started).toBeLessThan(400);
    await flush();
    const [call] = await createEngineCallLog(store).recent("docs", new Date(0));
    expect(call).toMatchObject({ outcome: "timed-out", error: "deadline" });
  });

  it("never fails the call when the store fails", async () => {
    const store = createMiniStore();
    const broken = {
      ...store,
      get: () => Promise.reject(new Error("store down")),
      query: () => Promise.reject(new Error("store down")),
      put: () => Promise.reject(new Error("store down")),
    } as typeof store;
    const docs = createStubSource({ name: "docs", items: docsItems });
    const service = createContextEngineService({
      store: broken,
      clock: () => new Date(NOW),
      engines: [{ name: "docs", adapter: "akashic", port: docs }],
      searchDeadlineMs: 200,
    });
    await expect(
      service.observe(docs).search("backups", new Date(NOW + 1000)),
    ).resolves.toBeDefined();
    await flush();
    // and the read says "not searched", not an error
    expect((await service.list()).engines[0]?.state).toBe("not-searched");
  });

  it("passes capabilities through unchanged", () => {
    const { docs } = setup();
    const observed = observeSource(docs, { record: () => undefined, clock: () => new Date() });
    expect(observed.capabilities()).toEqual(docs.capabilities());
    expect(observed.name).toBe("docs");
  });
});

describe("the state and the detail", () => {
  it("turns unreachable after 3 failed searches and survives a restart", async () => {
    const { service, docs, store, clock } = setup();
    docs.down = true;
    for (let i = 0; i < 3; i++) {
      await service
        .observe(docs)
        .search("backups", new Date(NOW + 1000))
        .catch(() => undefined);
      await flush();
    }
    expect((await service.get("docs"))?.engine.state).toBe("unreachable");
    // a fresh service over the same store (a deploy) reads the same state
    const again = createContextEngineService({
      store,
      clock,
      engines: [{ name: "docs", adapter: "akashic", port: docs }],
      searchDeadlineMs: 200,
    });
    expect((await again.list()).engines[0]?.state).toBe("unreachable");
  });

  it("gives the last search, the latency and the capabilities from capabilities()", async () => {
    const { service, docs, notes } = setup();
    for (let i = 0; i < 3; i++) {
      await service.observe(docs).search("backups", new Date(NOW + 1000));
      await flush();
    }
    const detail = await service.get("docs");
    expect(detail?.engine.state).toBe("reachable");
    expect(detail?.engine.lastSearch?.outcome).toBe("ok");
    expect(detail?.latency.searches).toBe(3);
    expect(detail?.latency.medianMs).not.toBeNull();
    expect(detail?.runsOn).toBeNull();
    // docs: exact versions; one row per built capability
    expect(detail?.capabilities.map((c) => [c.id, c.state])).toEqual([
      ["search", "reported"],
      ["fetch", "reported"],
      ["versions", "reported"],
    ]);
    expect(detail?.engine.versions).toBe("exact");
    expect(notes.capabilities().personal).toBe(true);
  });

  it("words versions from capabilities(): unknown, as indexed, exact", async () => {
    const store = createMiniStore();
    const make = (name: string, caps: ReturnType<typeof createStubSource>["capabilities"]) => ({
      ...createStubSource({ name, items: [] }),
      capabilities: caps,
    });
    const none = make("none", () => ({
      currentVersion: false,
      versionBasis: "exact",
      kind: "document",
    }));
    const indexed = make("indexed", () => ({
      currentVersion: true,
      versionBasis: "as-indexed",
      kind: "document",
    }));
    const service = createContextEngineService({
      store,
      clock: () => new Date(NOW),
      engines: [
        { name: "none", adapter: "x", port: none },
        { name: "indexed", adapter: "x", port: indexed },
      ],
      searchDeadlineMs: 200,
    });
    const [a, b] = (await service.list()).engines;
    expect([a?.versions, b?.versions]).toEqual(["unknown", "as-indexed"]);
    expect((await service.get("none"))?.capabilities.at(-1)).toMatchObject({
      id: "versions",
      state: "not-reported",
    });
    expect((await service.get("indexed"))?.capabilities.at(-1)).toMatchObject({
      id: "versions",
      state: "in-part",
    });
  });

  it("reads needs-you from the Inbox by entity once it is bound", async () => {
    const { service } = setup();
    service.bindInbox(async () => [
      { entity: { kind: "engine", id: "docs" } },
      { entity: { kind: "engine", id: "docs" } },
      { entity: { kind: "vm", id: "docs" } },
    ]);
    const list = await service.list();
    expect(list.engines.map((e) => e.needsYou)).toEqual([2, 0]);
  });
});

describe("the call ring", () => {
  it("writes over the oldest slot instead of growing", async () => {
    const store = createMiniStore();
    const log = createEngineCallLog(store);
    for (let i = 0; i < ENGINE_CALL_RING + 5; i++) {
      await log.record({
        engine: "docs",
        op: "search",
        outcome: "ok",
        ms: i,
        at: new Date(NOW + i),
        error: null,
        hits: 1,
      });
    }
    const all = await store.query("engine-call", { where: { engine: "docs" } }, { limit: 2000 });
    expect(all.items).toHaveLength(ENGINE_CALL_RING);
    const recent = await log.recent("docs", new Date(0));
    expect(recent[0]?.ms).toBe(ENGINE_CALL_RING + 4);
  });

  it("continues the sequence after a restart", async () => {
    const store = createMiniStore();
    const input = {
      engine: "docs",
      op: "search" as const,
      outcome: "ok" as const,
      ms: 5,
      error: null,
      hits: 0,
    };
    await createEngineCallLog(store).record({ ...input, at: new Date(NOW) });
    await createEngineCallLog(store).record({ ...input, at: new Date(NOW + 1) });
    const recent = await createEngineCallLog(store).recent("docs", new Date(0));
    expect(recent.map((r) => r.seq)).toEqual([2, 1]);
  });

  it("drops calls older than 8 days from reads", async () => {
    const store = createMiniStore();
    const log = createEngineCallLog(store);
    const base = {
      engine: "docs",
      op: "search" as const,
      outcome: "ok" as const,
      ms: 5,
      error: null,
      hits: 0,
    };
    await log.record({ ...base, at: new Date(NOW - 9 * 86_400_000) });
    await log.record({ ...base, at: new Date(NOW) });
    const kept = await log.recent("docs", new Date(NOW - 8 * 86_400_000));
    expect(kept).toHaveLength(1);
  });
});

describe("citations in 7 days", () => {
  it("counts the citations whose handle came from the engine, and the share of answers", async () => {
    const { service, docs, live, store, notes } = setup();
    const h = makeQa(
      { answer: () => ["Backups run nightly [S1]. ", "They are cited twice [S1]."] },
      {
        store,
        sources: [service.observe(docs), service.observe(notes), live],
        clock: () => new Date(),
      },
    );
    const a = await ask(h, "when do backups run nightly?");
    await h.qa.idle();
    const record = await readAnswer({ ...h, store } as never, a.claim.answer.id);
    // the answer carries the source of each handle, so the engine of a citation is known
    expect(record.handles.map((x) => x.source)).toContain("docs");
    await flush();
    const real = createContextEngineService({
      store,
      clock: () => new Date(),
      engines: [
        { name: "docs", adapter: "akashic", port: docs },
        { name: "notes", adapter: "source-mcp", port: notes },
      ],
      searchDeadlineMs: 200,
    });
    const list = await real.list();
    const docsRow = list.engines.find((e) => e.name === "docs");
    expect(docsRow?.citations.count).toBeGreaterThanOrEqual(1);
    expect(docsRow?.citations.answersCiting).toBe(1);
    expect(docsRow?.citations.answers).toBe(1);
    expect(list.engines.find((e) => e.name === "notes")?.citations.count).toBe(0);
    // the same answer also produced engine calls for docs
    expect(docsRow?.lastSearch?.outcome).toBe("ok");
  });
});

describe("try a search (spec 083)", () => {
  it("calls only the named engine, once, and records it as an ordinary engine call", async () => {
    const { service, docs, notes, store } = setup();
    const result = await service.trySearch("docs", "backup nightly");
    expect(result).toMatchObject({ outcome: "ok", error: null });
    expect(result?.hits[0]).toMatchObject({ rank: 1, id: "runbook", title: "Backup runbook" });
    expect(docs.calls.search).toBe(1);
    expect(notes.calls.search).toBe(0);
    await flush();
    const calls = await createEngineCallLog(store).recent("docs", new Date(0));
    expect(calls.filter((c) => c.op === "search")).toHaveLength(1);
    expect((await createEngineCallLog(store).recent("notes", new Date(0))).length).toBe(0);
  });

  it("returns null for an unknown engine and calls nothing", async () => {
    const { service, docs, notes } = setup();
    expect(await service.trySearch("nope", "x")).toBeNull();
    expect(await service.tryFetch("nope", "x")).toBeNull();
    expect(docs.calls.search + notes.calls.search + docs.calls.fetch).toBe(0);
  });

  it("a search past the engine's deadline is a timed-out outcome, not a throw", async () => {
    const { service, docs } = setup({ deadlineMs: 20 });
    docs.delayMs = 200;
    const result = await service.trySearch("docs", "backup");
    expect(result).toMatchObject({ outcome: "timed-out", error: "deadline", hits: [] });
  });

  it("a refused connection is a failed outcome with the short code, never the message", async () => {
    const { service, docs } = setup();
    docs.down = true;
    const result = await service.trySearch("docs", "backup");
    expect(result).toMatchObject({ outcome: "failed", error: "unreachable", hits: [] });
    expect(JSON.stringify(result)).not.toContain("down");
  });

  it("fetch returns the item cut to the answer chunk length, and gone as null", async () => {
    const { service, docs } = setup();
    const long = "x".repeat(CHUNK_SIZE + 50);
    const big = createStubSource({ name: "docs", items: [{ id: "big", content: long }] });
    const bigService = createContextEngineService({
      store: createMiniStore(),
      clock: () => new Date(NOW),
      engines: [{ name: "docs", adapter: "akashic", port: big }],
      searchDeadlineMs: 200,
    });
    const fetched = await bigService.tryFetch("docs", "big");
    expect(fetched?.item?.content).toHaveLength(CHUNK_SIZE);
    expect(fetched?.item?.truncated).toBe(true);
    const short = await service.tryFetch("docs", "runbook");
    expect(short?.item).toMatchObject({ id: "runbook", truncated: false });
    expect(docs.calls.fetch).toBe(1);
    const gone = await service.tryFetch("docs", "missing");
    expect(gone).toMatchObject({ item: null, outcome: "ok" });
  });
});
