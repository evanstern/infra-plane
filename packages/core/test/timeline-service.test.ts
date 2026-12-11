import { describe, expect, it } from "vitest";
import {
  createTimelineService,
  type EventSource,
  type SourceQuery,
  type SourceResult,
} from "../src/app/timeline.js";
import {
  compareNewestFirst,
  isBefore,
  isTimelineError,
  type TimelineEvent,
  type TimelineKind,
} from "../src/domain/timeline.js";

const t0 = Date.parse("2026-12-10T10:00:00.000Z");

const ev = (
  id: string,
  minute: number,
  kind: TimelineKind,
  entity: string | null = null,
): TimelineEvent => ({
  id,
  at: new Date(t0 + minute * 60_000).toISOString(),
  kind,
  actor: { kind: "system" },
  via: null,
  summary: id,
  entity: entity as TimelineEvent["entity"],
  outcome: null,
  link: null,
  source: "test",
});

/** A source over a fixed list that honours the query the way a real one must. */
const listSource = (
  name: string,
  kinds: readonly TimelineKind[],
  events: TimelineEvent[],
  calls: SourceQuery[] = [],
): EventSource => ({
  name,
  kinds,
  list: async (q): Promise<SourceResult> => {
    calls.push(q);
    const out = events
      .filter((e) => (q.kinds ? q.kinds.includes(e.kind) : true))
      .filter((e) => (q.entity ? e.entity === q.entity : true))
      .filter((e) => (q.from ? Date.parse(e.at) >= q.from.getTime() : true))
      .filter((e) => (q.to ? Date.parse(e.at) <= q.to.getTime() : true))
      .filter((e) => (q.before ? isBefore(e, q.before) : true))
      .sort(compareNewestFirst)
      .slice(0, q.limit);
    return { events: out };
  },
});

const throwing = (name: string, kinds: readonly TimelineKind[]): EventSource => ({
  name,
  kinds,
  list: async () => {
    throw new Error("boom");
  },
});

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "none";
  } catch (e) {
    return isTimelineError(e) ? e.code : `other:${String(e)}`;
  }
};

describe("timeline service", () => {
  it("merges sources newest first and reports nothing unreachable", async () => {
    const svc = createTimelineService({
      sources: [
        listSource(
          "a",
          ["plan.proposed"],
          [ev("a:1", 1, "plan.proposed"), ev("a:3", 3, "plan.proposed")],
        ),
        listSource("b", ["backup.run"], [ev("b:2", 2, "backup.run"), ev("b:4", 4, "backup.run")]),
      ],
    });
    const page = await svc.list({});
    expect(page.events.map((e) => e.id)).toEqual(["b:4", "a:3", "b:2", "a:1"]);
    expect(page).toMatchObject({ nextCursor: null, unreachable: [] });
  });

  it("skips a source whose kinds miss the kind filter, and passes the filters down", async () => {
    const calls: SourceQuery[] = [];
    const a = listSource("a", ["plan.proposed"], [ev("a:1", 1, "plan.proposed", "vm:101")], calls);
    const bCalls: SourceQuery[] = [];
    const b = listSource("b", ["backup.run"], [ev("b:1", 2, "backup.run", "vm:101")], bCalls);
    const svc = createTimelineService({ sources: [a, b] });
    const page = await svc.list({
      kind: "plan.proposed",
      entity: "vm:101",
      actor: "system",
      from: "2026-12-10T09:00:00.000Z",
      to: "2026-12-10T11:00:00.000Z",
      limit: "10",
    });
    expect(page.events.map((e) => e.id)).toEqual(["a:1"]);
    expect(bCalls).toHaveLength(0);
    expect(calls[0]).toMatchObject({
      kinds: ["plan.proposed"],
      entity: "vm:101",
      actor: "system",
      from: new Date("2026-12-10T09:00:00.000Z"),
      to: new Date("2026-12-10T11:00:00.000Z"),
    });
    expect(calls[0]?.limit).toBeGreaterThanOrEqual(10);
  });

  it("accepts kind repeated or comma-separated, and a numeric limit", async () => {
    const calls: SourceQuery[] = [];
    const svc = createTimelineService({
      sources: [listSource("a", ["plan.proposed", "backup.run"], [], calls)],
    });
    await svc.list({ kind: ["plan.proposed", "backup.run"], limit: 5 });
    await svc.list({ kind: "plan.proposed,backup.run" });
    expect(calls[0]?.kinds).toEqual(["plan.proposed", "backup.run"]);
    expect(calls[1]?.kinds).toEqual(["plan.proposed", "backup.run"]);
  });

  it("reports a throwing source in unreachable and still returns the others", async () => {
    const svc = createTimelineService({
      sources: [
        throwing("audit", ["plan.proposed"]),
        listSource("b", ["backup.run"], [ev("b:1", 1, "backup.run")]),
      ],
    });
    const page = await svc.list({});
    expect(page.events.map((e) => e.id)).toEqual(["b:1"]);
    expect(page.unreachable).toEqual(["audit"]);
  });

  it("adds the unreachable names a source reports itself, once", async () => {
    const partial: EventSource = {
      name: "backups",
      kinds: ["backup.run"],
      list: async () => ({ events: [ev("b:1", 1, "backup.run")], unreachable: ["arch", "arch"] }),
    };
    const page = await createTimelineService({
      sources: [partial, throwing("audit", ["plan.proposed"])],
    }).list({});
    expect(page.events).toHaveLength(1);
    expect(page.unreachable).toEqual(["arch", "audit"]);
  });

  it("walks every page with no repeat and no gap, across sources with equal times", async () => {
    const aEvents: TimelineEvent[] = [];
    const bEvents: TimelineEvent[] = [];
    for (let i = 0; i < 40; i++) {
      // Pairs share a minute across the two sources, and some share ids' prefix.
      aEvents.push(ev(`a:${String(i).padStart(2, "0")}`, Math.floor(i / 2), "plan.proposed"));
      bEvents.push(ev(`b:${String(i).padStart(2, "0")}`, Math.floor(i / 3), "backup.run"));
    }
    const svc = createTimelineService({
      sources: [
        listSource("a", ["plan.proposed"], aEvents),
        listSource("b", ["backup.run"], bEvents),
      ],
    });
    const expected = [...aEvents, ...bEvents].sort(compareNewestFirst).map((e) => e.id);
    for (const limit of [1, 7, 10, 80, 200]) {
      const seen: string[] = [];
      let cursor: string | undefined;
      for (let guard = 0; guard < 200; guard++) {
        const page = await svc.list({ limit: String(limit), ...(cursor ? { cursor } : {}) });
        seen.push(...page.events.map((e) => e.id));
        if (page.nextCursor === null) break;
        expect(page.events).toHaveLength(limit);
        cursor = page.nextCursor;
      }
      expect(seen).toEqual(expected);
    }
  });

  it("gives no next cursor when the last page ends exactly at the end", async () => {
    const svc = createTimelineService({
      sources: [
        listSource(
          "a",
          ["plan.proposed"],
          [ev("a:1", 1, "plan.proposed"), ev("a:2", 2, "plan.proposed")],
        ),
      ],
    });
    expect((await svc.list({ limit: "2" })).nextCursor).toBeNull();
    expect((await svc.list({ limit: "1" })).nextCursor).not.toBeNull();
  });

  it("uses a default limit of 50 and caps at 200", async () => {
    const events = Array.from({ length: 60 }, (_, i) =>
      ev(`a:${String(i).padStart(2, "0")}`, i, "plan.proposed"),
    );
    const svc = createTimelineService({ sources: [listSource("a", ["plan.proposed"], events)] });
    expect((await svc.list({})).events).toHaveLength(50);
    expect(await codeOf(svc.list({ limit: "201" }))).toBe("timeline.invalid_filter");
  });

  it.each([
    ["from", { from: "yesterday" }],
    ["to", { to: "not a date" }],
    ["window", { from: "2026-12-10T11:00:00.000Z", to: "2026-12-10T10:00:00.000Z" }],
    ["entity", { entity: "vm:abc" }],
    ["entity grammar", { entity: "host:x" }],
    ["kind", { kind: "deploy" }],
    ["kind in a list", { kind: "backup.run,deploy" }],
    ["empty kind", { kind: "" }],
    ["actor", { actor: "" }],
    ["limit zero", { limit: "0" }],
    ["limit text", { limit: "ten" }],
    ["limit fraction", { limit: "1.5" }],
    ["limit negative", { limit: -3 }],
  ])("refuses a bad %s as timeline.invalid_filter, naming the parameter", async (_n, q) => {
    const svc = createTimelineService({ sources: [] });
    expect(await codeOf(svc.list(q))).toBe("timeline.invalid_filter");
    const param = Object.keys(q)[0] as string;
    await expect(svc.list(q)).rejects.toThrow(new RegExp(param.split(" ")[0] as string));
  });

  it("refuses a cursor that does not decode as timeline.invalid_cursor", async () => {
    const svc = createTimelineService({ sources: [] });
    expect(await codeOf(svc.list({ cursor: "garbage!" }))).toBe("timeline.invalid_cursor");
    expect(await codeOf(svc.list({ cursor: "e30" }))).toBe("timeline.invalid_cursor");
  });

  it("returns an empty page, not an error, with no sources", async () => {
    expect(await createTimelineService({ sources: [] }).list({})).toEqual({
      events: [],
      nextCursor: null,
      unreachable: [],
    });
  });
});
