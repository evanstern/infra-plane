// Spec 085: the unreachable streak and state with configurable limits, the engine.unreachable
// Inbox item (one, closes itself, no URL or token), the 48-cell strip and its "counts from", and
// the timeline's state changes. Real service over the mini store with scripted stub sources.
import { describe, expect, it } from "vitest";
import { buildHealth } from "../src/app/engines/health.js";
import {
  createEngineCallLog,
  ENGINE_CALL_RING,
  type EngineCallRecord,
} from "../src/app/engines/records.js";
import { createContextEngineService } from "../src/app/engines/service.js";
import { DEFAULT_ENGINE_STATE_RULES } from "../src/app/engines/state.js";
import { createInboxService } from "../src/app/inbox/service.js";
import type { InventorySnapshot } from "../src/app/inventory.js";
import { createTimelineService } from "../src/app/timeline.js";
import { createEngineEventSource } from "../src/app/timeline-engines.js";
import { backupState } from "./support/inbox-fixtures.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubSource } from "./support/stub-source.js";

const NOW = Date.parse("2026-12-10T12:10:00Z");

const setup = (rules = DEFAULT_ENGINE_STATE_RULES) => {
  const store = createMiniStore();
  let now = NOW;
  const clock = () => new Date(now);
  const notes = createStubSource({
    name: "notes",
    items: [{ id: "n1", title: "Spare disk", content: "The spare disk is in the blue box." }],
  });
  const service = createContextEngineService({
    store,
    clock,
    engines: [{ name: "notes", adapter: "source-mcp", port: notes }],
    searchDeadlineMs: 200,
    rules,
  });
  const inbox = createInboxService({
    store,
    clock,
    hypervisorLabel: "Test",
    backups: { state: () => backupState([]), refreshNow: async () => undefined },
    inventory: {
      snapshot: () =>
        ({ nodes: [], vms: [], confirmedAt: clock(), stale: false }) as InventorySnapshot,
    },
    engines: service,
  });
  const search = async () => {
    now += 60_000;
    await service.trySearch("notes", "spare disk");
    await new Promise((r) => setTimeout(r, 10));
  };
  return { service, inbox, notes, search, store, clock };
};

const engineItems = async (inbox: ReturnType<typeof setup>["inbox"]) =>
  (await inbox.list()).groups
    .flatMap((g) => g.items)
    .filter((i) => i.kind === "engine.unreachable");

describe("unreachable after N failed searches, closing on an answer", () => {
  it("raises exactly one item after the limit and closes it when a search answers", async () => {
    const { service, inbox, notes, search } = setup();
    await search();
    notes.down = true;
    await search();
    await search();
    expect((await service.get("notes"))?.engine.state).toBe("reachable");
    expect(await engineItems(inbox)).toHaveLength(0);
    await search();
    expect((await service.get("notes"))?.engine.state).toBe("unreachable");
    await search();
    const items = await engineItems(inbox);
    expect(items).toHaveLength(1);
    const item = items[0];
    expect(item).toMatchObject({
      id: "engine.unreachable:notes",
      group: "this-week",
      title: "notes is not answering",
      entity: { kind: "engine", id: "notes" },
    });
    const detail = await service.get("notes");
    expect(detail?.unreachable).toMatchObject({ failuresInRow: 4, error: "unreachable" });
    expect(detail?.unreachable?.lastAnsweredAt).not.toBeNull();
    const facts = JSON.stringify(item?.evidence.map((e) => e.fact));
    expect(facts).toContain("Error code: unreachable");
    expect(facts).toContain("4 failed searches in a row");
    expect(facts).toContain("Answers go on without it");
    expect(facts).not.toMatch(/https?:|token|bearer/i);
    notes.down = false;
    await search();
    expect(await engineItems(inbox)).toHaveLength(0);
    expect((await service.get("notes"))?.unreachable).toBeNull();
  });

  it("honours a configured limit", async () => {
    const { service, notes, search } = setup({
      ...DEFAULT_ENGINE_STATE_RULES,
      unreachableAfter: 1,
    });
    notes.down = true;
    await search();
    expect((await service.get("notes"))?.engine.state).toBe("unreachable");
  });

  it("says it never answered when no search succeeded", async () => {
    const { inbox, notes, search } = setup();
    notes.down = true;
    for (let i = 0; i < 3; i++) await search();
    const facts = (await engineItems(inbox))[0]?.evidence.map((e) => e.fact).join("|");
    expect(facts).toContain("Not answered since infra-plane started recording");
  });
});

const call = (over: Partial<EngineCallRecord> & { at: string }): EngineCallRecord => ({
  id: `engine-call:notes:${over.seq ?? 1}`,
  version: 1,
  createdAt: new Date(over.at),
  seq: 1,
  engine: "notes",
  op: "search",
  outcome: "ok",
  ms: 50,
  error: null,
  hits: 1,
  ...over,
});

describe("the reachability strip", () => {
  const input = (calls: EngineCallRecord[]) => ({
    engine: "notes",
    calls,
    now: new Date(NOW),
    deadlineMs: 1000,
    rules: DEFAULT_ENGINE_STATE_RULES,
    currentVersion: false,
  });

  it("classifies answered, slow, failed and no-calls half-hours from the records", () => {
    // NOW is 12:10; the last cell is 12:00-12:30, the one before 11:30-12:00.
    const calls = [
      call({ at: "2026-12-10T12:05:00Z", seq: 5 }),
      call({ at: "2026-12-10T11:40:00Z", seq: 4, ms: 900 }),
      call({ at: "2026-12-10T11:10:00Z", seq: 3, outcome: "failed", error: "unreachable", ms: 5 }),
      call({ at: "2026-12-10T11:12:00Z", seq: 2, outcome: "timed-out", error: "deadline" }),
    ];
    const h = buildHealth(input(calls));
    expect(h.cells).toHaveLength(48);
    expect(h.cells.at(-1)).toMatchObject({ state: "answered", searches: 1 });
    expect(h.cells.at(-2)?.state).toBe("slow");
    expect(h.cells.at(-3)).toMatchObject({ state: "failed", searches: 2, failures: 2 });
    expect(h.cells.at(-4)?.state).toBe("no-calls");
    expect(h.cells.at(0)?.start).toBe("2026-12-09T12:30:00.000Z");
    expect(h.countingFrom).toBeNull();
  });

  it("a half-hour with one answer and one failure reads answered", () => {
    const h = buildHealth(
      input([
        call({ at: "2026-12-10T12:01:00Z", seq: 2, outcome: "failed", error: "unreachable" }),
        call({ at: "2026-12-10T12:02:00Z", seq: 3 }),
      ]),
    );
    expect(h.cells.at(-1)?.state).toBe("answered");
  });

  it("says from when it counts when the ring is full and its oldest call is inside 24 hours", () => {
    const calls = Array.from({ length: ENGINE_CALL_RING }, (_, i) =>
      call({ at: new Date(NOW - 3_600_000 + i * 1000).toISOString(), seq: i + 1 }),
    );
    const h = buildHealth(input(calls));
    expect(h.countingFrom).toBe(new Date(NOW - 3_600_000).toISOString());
    expect(buildHealth(input(calls.slice(0, 10))).countingFrom).toBeNull();
  });

  it("draws the version row only for an engine that reports versions, from recorded calls", () => {
    const calls = [
      call({ at: "2026-12-10T12:05:00Z", seq: 2, op: "fetch" }),
      call({ at: "2026-12-10T12:04:00Z", seq: 1, op: "version", outcome: "failed", error: "x" }),
    ];
    expect(buildHealth(input(calls)).rows.map((r) => r.op)).toEqual(["search", "fetch"]);
    const h = buildHealth({ ...input(calls), currentVersion: true });
    expect(h.rows.map((r) => r.op)).toEqual(["search", "fetch", "version"]);
    expect(h.rows[2]).toMatchObject({ calls: 1, failures: 1 });
    expect(h.rows[0]).toMatchObject({ newest: null, calls: 0 });
  });
});

describe("state changes on the timeline", () => {
  it("emits unreachable, answering again, slow and no longer slow, tied to the engine", async () => {
    const { service, notes, search } = setup();
    await search();
    notes.down = true;
    for (let i = 0; i < 3; i++) await search();
    notes.down = false;
    await search();
    const timeline = createTimelineService({ sources: [createEngineEventSource(service)] });
    const page = await timeline.list({ entity: "engine:notes" });
    expect(page.events.map((e) => e.kind)).toEqual(["engine.recovered", "engine.unreachable"]);
    expect(page.events.map((e) => e.summary)).toEqual([
      "notes is answering again",
      "notes became unreachable",
    ]);
    expect(page.events.every((e) => e.entity === "engine:notes")).toBe(true);
    expect((await timeline.list({ entity: "node:x" })).events).toEqual([]);
    expect((await timeline.list({ kind: "engine.recovered" })).events).toHaveLength(1);
  });

  it("emits became slow and no longer slow", async () => {
    const { service, store } = setup();
    const log = createEngineCallLog(store);
    const rec = (n: number, ms: number) =>
      log.record({
        engine: "notes",
        op: "search",
        outcome: "ok",
        ms,
        at: new Date(NOW - (30 - n) * 60_000),
        error: null,
        hits: 1,
      });
    // 200 ms deadline, half is 100 ms: one fast, then slow ones, then enough fast ones.
    await rec(0, 10);
    for (let n = 1; n <= 10; n++) await rec(n, 150);
    for (let n = 11; n <= 22; n++) await rec(n, 10);
    const events = await service.stateChanges("notes");
    expect(events.map((e) => e.kind)).toEqual(["engine.slow", "engine.slow-cleared"]);
  });
});
