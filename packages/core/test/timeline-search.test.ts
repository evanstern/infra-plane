// Spec 099 T003, T005: text search over merged pages with the scan cap, and agent key labels.
import { describe, expect, it } from "vitest";
import { createTimelineService, type EventSource, type SourceQuery } from "../src/app/timeline.js";
import {
  compareNewestFirst,
  isBefore,
  isTimelineError,
  type TimelineEvent,
} from "../src/domain/timeline.js";

const t0 = Date.parse("2026-12-10T10:00:00.000Z");

const ev = (
  n: number,
  summary: string,
  params?: Record<string, string>,
  actor: TimelineEvent["actor"] = { kind: "system" },
): TimelineEvent => ({
  id: `e-${String(n).padStart(5, "0")}`,
  at: new Date(t0 + n * 60_000).toISOString(),
  kind: "plan.proposed",
  actor,
  via: null,
  summary,
  entity: null,
  outcome: null,
  link: null,
  source: "test",
  ...(params ? { params } : {}),
});

const source = (events: TimelineEvent[], calls: SourceQuery[] = []): EventSource => ({
  name: "test",
  kinds: ["plan.proposed"],
  list: async (q) => {
    calls.push(q);
    return {
      events: events
        .filter((e) => (q.before ? isBefore(e, q.before) : true))
        .sort(compareNewestFirst)
        .slice(0, q.limit),
    };
  },
});

/** 3,000 events, newest first by number; only a few carry the needle. */
const many = (needleAt: number[]): TimelineEvent[] =>
  Array.from({ length: 3000 }, (_, i) =>
    needleAt.includes(i)
      ? ev(i, `Proposed snapshot "x" of demo-web`, { name: "Pre-Upgrade" })
      : ev(i, `Proposed reboot of demo-web`),
  );

describe("timeline text search (spec 099 D3)", () => {
  it("matches summary, entity and params case-insensitively, and combines with filters", async () => {
    const withEntity: TimelineEvent = { ...ev(5, "plain"), entity: "service:Media-Box" as never };
    const svc = createTimelineService({
      sources: [
        source([
          ev(1, "Created agent key CI-Bot"),
          ev(2, "Proposed snapshot", { name: "pre-upgrade" }),
          withEntity,
          ev(3, "nothing"),
        ]),
      ],
    });
    const byParam = await svc.list({ q: "PRE-UPGRADE" });
    expect(byParam.events.map((e) => e.id)).toEqual(["e-00002"]);
    expect((await svc.list({ q: "ci-bot" })).events).toHaveLength(1);
    expect((await svc.list({ q: "media-box" })).events.map((e) => e.id)).toEqual(["e-00005"]);
    expect((await svc.list({ q: "pre-upgrade", actor: "agent:none" })).events).toHaveLength(1);
    expect(byParam.nextCursor).toBeNull();
    expect(byParam.searchedTo).toBe(ev(1, "").at);
  });

  it("an empty q is no search and adds no searchedTo", async () => {
    const svc = createTimelineService({ sources: [source([ev(1, "a")])] });
    const page = await svc.list({ q: "   " });
    expect(page.events).toHaveLength(1);
    expect(page).not.toHaveProperty("searchedTo");
  });

  it("refuses a q that is too long", async () => {
    const svc = createTimelineService({ sources: [source([])] });
    await expect(svc.list({ q: "x".repeat(201) })).rejects.toSatisfy(isTimelineError);
  });

  it("reads older pages until the limit is filled", async () => {
    const calls: SourceQuery[] = [];
    const svc = createTimelineService({ sources: [source(many([2900, 2500, 700]), calls)] });
    const page = await svc.list({ q: "pre-upgrade", limit: 2 });
    expect(page.events.map((e) => e.id)).toEqual(["e-02900", "e-02500"]);
    expect(page.nextCursor).not.toBeNull();
    // Newest first: the third match (number 700) is found on the next page.
    const next = await svc.list({ q: "pre-upgrade", limit: 2, cursor: page.nextCursor as string });
    expect(next.events.map((e) => e.id)).toEqual(["e-00700"]);
    expect(next.nextCursor).toBeNull();
  });

  it("stops at 2,000 events scanned with a cursor and searchedTo, and Search further continues", async () => {
    const svc = createTimelineService({ sources: [source(many([100]))] });
    const first = await svc.list({ q: "pre-upgrade" });
    expect(first.events).toHaveLength(0);
    expect(first.nextCursor).not.toBeNull();
    // 2,000 newest of 3,000 numbered 0..2999: the oldest scanned is number 70000.
    expect(first.searchedTo).toBe(ev(1000, "").at);
    const further = await svc.list({ q: "pre-upgrade", cursor: first.nextCursor as string });
    expect(further.events.map((e) => e.id)).toEqual(["e-00100"]);
    expect(further.nextCursor).toBeNull();
  });
});

describe("agent labels (spec 099 D5)", () => {
  it("adds the key's label to an agent actor and leaves others alone", async () => {
    const svc = createTimelineService({
      sources: [
        source([
          ev(1, "a", undefined, { kind: "agent", keyId: "k1" }),
          ev(2, "b", undefined, { kind: "agent", keyId: "k-gone" }),
          ev(3, "c", undefined, { kind: "operator", subject: "s", issuer: "i", name: "Ada" }),
        ]),
      ],
      agentLabels: async () => new Map([["k1", "ci-bot"]]),
    });
    const { events } = await svc.list({});
    expect(events.map((e) => e.actor)).toEqual([
      { kind: "operator", subject: "s", issuer: "i", name: "Ada" },
      { kind: "agent", keyId: "k-gone" },
      { kind: "agent", keyId: "k1", label: "ci-bot" },
    ]);
  });

  it("serves the page without labels when the lookup fails", async () => {
    const svc = createTimelineService({
      sources: [source([ev(1, "a", undefined, { kind: "agent", keyId: "k1" })])],
      agentLabels: async () => {
        throw new Error("down");
      },
    });
    expect((await svc.list({})).events[0]?.actor).toEqual({ kind: "agent", keyId: "k1" });
  });
});
