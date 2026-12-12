// Spec 054 T002: the five sections of a digest, with source refs, dedup, bounds and period edges.
import { DIGEST_FACTS_MAX } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { gatherDigest, numberSections } from "../src/app/reports/digest.js";
import { inPeriod, resolvePeriod } from "../src/app/reports/period.js";
import { GateError } from "../src/domain/plan.js";
import { emptyWorld, event, fakeSources, fullWorld } from "./support/digest-fakes.js";

const period = {
  start: "2026-12-07T00:00:00.000Z",
  end: "2026-12-14T00:00:00.000Z",
  timeZone: "UTC",
};

const section = async (w = fullWorld()) => {
  const g = await gatherDigest(fakeSources(w), period);
  return Object.fromEntries(g.map((s) => [s.id, s]));
};

describe("gatherDigest", () => {
  it("reads all five sections with a source id on every fact", async () => {
    const s = await section();
    expect(Object.keys(s)).toEqual(["changed", "failed", "drifted", "unverified", "health"]);
    expect(s.changed?.facts.map((f) => f.sourceId)).toEqual(["timeline:audit:a1"]);
    expect(s.failed?.facts.map((f) => f.sourceId).sort()).toEqual([
      "agent-run:run-1",
      "backup:archive:b1",
      "plan:urn:infra-plane:plan:f1",
      "timeline:schedule-run:r1",
    ]);
    expect(s.drifted?.facts.map((f) => f.sourceId).sort()).toEqual([
      "coverage:svc-example:docs",
      "plan:urn:infra-plane:plan:d1",
    ]);
    expect(s.unverified?.facts.map((f) => f.sourceId)).toEqual(["backup-subject:vm:101"]);
    expect(s.unverified?.facts[0]?.text).toContain("newest backup unverified");
    expect(s.unverified?.facts[0]?.text).toContain("restore proof stale");
    expect(s.health?.facts.map((f) => f.sourceId).sort()).toEqual([
      "check:gatus:1",
      "check:gatus:2",
    ]);
    expect(s.health?.facts.find((f) => f.sourceId === "check:gatus:1")?.text).toContain(
      "recovered",
    );
    expect(s.health?.facts.find((f) => f.sourceId === "check:gatus:2")?.text).toContain(
      "still down",
    );
    for (const sec of Object.values(s)) for (const f of sec.facts) expect(f.sourceId).not.toBe("");
  });

  it("keeps a failed apply out of Changed, since Failed reads it from the plan", async () => {
    const s = await section();
    expect(s.changed?.facts.some((f) => f.sourceId === "timeline:audit:a2")).toBe(false);
  });

  it("skips sections that were not asked for", async () => {
    const g = await gatherDigest(fakeSources(fullWorld()), period, ["health"]);
    expect(g.map((x) => x.id)).toEqual(["health"]);
  });

  it("deduplicates by source id", async () => {
    const w = fullWorld();
    w.plans.push({ ...w.plans[0] });
    w.backupRuns.push({ ...w.backupRuns[0] });
    const s = await section(w);
    expect(s.failed?.facts.filter((f) => f.sourceId.startsWith("plan:"))).toHaveLength(1);
    expect(s.failed?.facts.filter((f) => f.sourceId.startsWith("backup:"))).toHaveLength(1);
  });

  it("includes the start of the period and leaves out its end", async () => {
    const w = emptyWorld();
    w.events = [
      event({ id: "in-start", at: period.start }),
      event({ id: "at-end", at: period.end }),
      event({ id: "before", at: "2026-12-06T23:59:59.999Z" }),
    ];
    const s = await section(w);
    expect(s.changed?.facts.map((f) => f.sourceId)).toEqual(["timeline:in-start"]);
  });

  it("pages through the timeline", async () => {
    const w = emptyWorld();
    w.timelinePageSize = 3;
    w.events = Array.from({ length: 8 }, (_, i) =>
      event({ id: `e${i}`, at: `2026-12-08T10:0${i}:00.000Z` }),
    );
    const s = await section(w);
    expect(s.changed?.facts).toHaveLength(8);
  });

  it("names a source that could not be read and still returns the rest", async () => {
    const w = fullWorld();
    w.unreachable = ["backups"];
    const src = fakeSources(w);
    const broken = {
      ...src,
      health: {
        report: () => {
          throw new Error("down");
        },
      },
    };
    const g = await gatherDigest(broken as never, period);
    const health = g.find((x) => x.id === "health");
    expect(health?.facts).toEqual([]);
    expect(health?.unreadable).toEqual(["health"]);
    expect(g.find((x) => x.id === "changed")?.unreadable).toEqual(["backups"]);
  });
});

describe("numberSections", () => {
  it("caps a section at 200 facts and counts the rest", async () => {
    const w = emptyWorld();
    w.events = Array.from({ length: 230 }, (_, i) =>
      event({
        id: `e${String(i).padStart(3, "0")}`,
        at: new Date(Date.UTC(2026, 11, 8, 0, i)).toISOString(),
      }),
    );
    w.subjects = [
      {
        subject: { key: "vm:1", kind: "vm", name: "vm-example-01", notBackedUp: null },
        newest: null,
        flags: [],
      },
    ];
    const sections = numberSections(await gatherDigest(fakeSources(w), period));
    const changed = sections.find((x) => x.id === "changed");
    expect(changed?.facts).toHaveLength(DIGEST_FACTS_MAX);
    expect(changed?.omitted).toBe(30);
    expect(changed?.moreLink).toBe("/timeline");
    // Newest first: the oldest 30 are the ones left out.
    expect(changed?.facts[0]?.sourceId).toBe("timeline:e229");
    expect(sections.find((x) => x.id === "unverified")?.omitted).toBe(0);
    expect(sections.find((x) => x.id === "unverified")?.moreLink).toBeNull();
  });

  it("gives every fact a handle that is unique across the report", async () => {
    const sections = numberSections(await gatherDigest(fakeSources(fullWorld()), period));
    const handles = sections.flatMap((x) => x.facts.map((f) => f.handle));
    expect(new Set(handles).size).toBe(handles.length);
    expect(handles[0]).toBe("S1");
  });
});

describe("resolvePeriod", () => {
  it("is seven local days, so a week over a DST change is not 168 hours", () => {
    // New York fell back on 2026-11-01 and sprang forward on 2027-03-14.
    const end = new Date("2026-11-02T12:00:00Z"); // Mon 07:00 EST
    const p = resolvePeriod(end, "America/New_York");
    expect(p.start).toBe("2026-10-26T11:00:00.000Z"); // Mon 07:00 EDT
    expect(p.timeZone).toBe("America/New_York");
    expect((Date.parse(p.end) - Date.parse(p.start)) / 3_600_000).toBe(169);
    const spring = resolvePeriod(new Date("2027-03-15T11:00:00Z"), "America/New_York");
    expect((Date.parse(spring.end) - Date.parse(spring.start)) / 3_600_000).toBe(167);
  });

  it("is plain 168 hours in UTC and honors an override", () => {
    const now = new Date("2026-12-14T07:00:00Z");
    const p = resolvePeriod(now, "UTC");
    expect(p.start).toBe("2026-12-07T07:00:00.000Z");
    const o = resolvePeriod(now, "UTC", { start: new Date("2026-12-01T00:00:00Z") });
    expect(o.start).toBe("2026-12-01T00:00:00.000Z");
  });

  it("refuses a period that ends before it starts", () => {
    const now = new Date("2026-12-14T07:00:00Z");
    expect(() => resolvePeriod(now, "UTC", { start: now })).toThrow(GateError);
  });

  it("reads boundaries in the zone: an event just inside local Monday is in the period", () => {
    const p = resolvePeriod(new Date("2026-12-14T06:00:00Z"), "Asia/Tokyo"); // Mon 15:00 JST
    expect(p.start).toBe("2026-12-07T06:00:00.000Z");
    expect(inPeriod(p, "2026-12-07T06:00:00.000Z")).toBe(true);
    expect(inPeriod(p, "2026-12-07T05:59:59.999Z")).toBe(false);
    expect(inPeriod(p, "2026-12-14T06:00:00.000Z")).toBe(false);
  });
});
