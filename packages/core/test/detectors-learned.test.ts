// The `learned` detector kind (spec 130 SC1, ADR-0121): collecting until 14 days, a weekly pattern
// is not a drop, a sustained drop is down, a quiet baseline hour is not judged, a stopped workload
// is not a drop and an unreadable history is silent. Every instant is fixed; nothing reads the
// machine's clock or zone.
import { type DetectorConfig, learnedDetectorSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { analyseLearned, learnedKind } from "../src/app/detectors/kinds/learned.js";
import type { DetectorDeps } from "../src/app/detectors/kinds.js";
import type { HistoryRead } from "../src/app/history/router.js";
import { HOUR_MS } from "../src/ports/metrics-history.js";

type Learned = Extract<DetectorConfig, { kind: "learned" }>;
const config = (over: Record<string, unknown> = {}): Learned =>
  learnedDetectorSchema.parse({
    name: "quiet-vm",
    kind: "learned",
    entity: "vm:9002",
    ...over,
  }) as Learned;

/** A Tuesday, 23:30 UTC: the last two completed hours are 21:00 and 22:00. */
const TUE = new Date("2026-12-15T23:30:00.000Z");
const SUN = new Date("2026-12-13T03:30:00.000Z");

/** The usual load: 40 on every evening 18:00-23:00 UTC, 10 by day, 0.2 from 01:00 to 04:00. */
const usual = (t: Date): number => {
  const h = t.getUTCHours();
  if (h >= 18) return 40;
  if (h >= 1 && h < 4) return 0.2;
  return 10;
};

const series =
  (days: number, now: Date, override: (t: Date) => number | null = () => 0 / 0) =>
  (from: Date, to: Date): HistoryRead => {
    const points = [];
    const start = Math.max(
      from.getTime(),
      Math.floor(now.getTime() / HOUR_MS) * HOUR_MS - days * 24 * HOUR_MS,
    );
    for (let t = start; t < to.getTime(); t += HOUR_MS) {
      const o = override(new Date(t));
      points.push({ hour: new Date(t), value: Number.isNaN(o) ? usual(new Date(t)) : o });
    }
    return { ok: true, source: "history-example", points };
  };

const deps = (
  now: Date,
  read: (from: Date, to: Date) => HistoryRead,
  over: Partial<DetectorDeps> = {},
): DetectorDeps => ({
  now,
  startedAt: now,
  lastPing: async () => null,
  samples: () => [],
  workloadState: () => "running",
  expiry: async () => null,
  newestEvent: async () => ({ at: null, unreachable: false }),
  timeZone: "UTC",
  history: async (_k, _s, from, to) => read(from, to),
  ...over,
});

/** The last `n` completed hours before `now` read 1.2 instead of their usual. */
const dropped =
  (now: Date, n: number) =>
  (t: Date): number => {
    const last = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
    return t.getTime() >= last - n * HOUR_MS ? 1.2 : Number.NaN;
  };

describe("learned kind", () => {
  it("reads its declaration with the spec defaults", () => {
    const c = config();
    expect(c).toMatchObject({
      signal: "cpu",
      weeks: 4,
      dropPct: 25,
      sustain: "2h",
      minHistory: "14d",
      floorPct: 0.5,
      push: false,
    });
    expect(learnedKind.params(c)).toMatchObject({ push: false, weeks: 4 });
  });

  it("refuses declarations that cannot work", () => {
    expect(learnedDetectorSchema.safeParse({ name: "x", kind: "learned" }).success).toBe(false);
    expect(
      learnedDetectorSchema.safeParse({
        name: "x",
        kind: "learned",
        entity: "vm:1",
        sustain: "90m",
      }).success,
    ).toBe(false);
    expect(
      learnedDetectorSchema.safeParse({
        name: "x",
        kind: "learned",
        entity: "vm:1",
        signal: "events",
      }).success,
    ).toBe(false);
  });

  it("is silent with 'collecting: N of 14 days' until it has 14 days, never up", async () => {
    const r = await learnedKind.evaluate(config(), deps(TUE, series(5, TUE)));
    expect(r.state).toBe("silent");
    expect(r.reason).toBe("Collecting: 5 of 14 days of history");
    expect(r.source).toBe("history-example");
  });

  it("judges once 14 days exist: a usual hour is up", async () => {
    const r = await learnedKind.evaluate(config(), deps(TUE, series(15, TUE)));
    expect(r.state).toBe("up");
    expect(r.reason).toMatch(/^Activity 100% of usual for Tue 21:00-23:00/);
  });

  it("flags a 2-hour drop under 25% of usual with the hours in plain words", async () => {
    const r = await learnedKind.evaluate(config(), deps(TUE, series(21, TUE, dropped(TUE, 2))));
    expect(r.state).toBe("down");
    expect(r.reason).toBe("Activity 3% of usual for Tue 21:00-23:00 (usual 40%, now 1.2%)");
    expect(r.since).toEqual(new Date("2026-12-15T21:00:00.000Z"));
  });

  it("does not flag a drop of one hour when it must last two", async () => {
    const r = await learnedKind.evaluate(config(), deps(TUE, series(21, TUE, dropped(TUE, 1))));
    expect(r.state).toBe("up");
  });

  it("reads the hour of the week in the configured time zone", async () => {
    const r = await learnedKind.evaluate(
      config(),
      deps(TUE, series(21, TUE, dropped(TUE, 2)), { timeZone: "Europe/Berlin" }),
    );
    expect(r.reason).toBe("Activity 3% of usual for Tue 22:00-00:00 (usual 40%, now 1.2%)");
  });

  it("does not judge a quiet baseline hour: a quiet Sunday night is not a drop", async () => {
    const r = await learnedKind.evaluate(config(), deps(SUN, series(21, SUN, dropped(SUN, 2))));
    expect(r.state).toBe("up");
    expect(r.reason).toMatch(/too quiet to judge/);
  });

  it("takes the median over the weeks, so one odd week does not move the baseline", async () => {
    // The Tuesday before was 0 in the same hours; the other three weeks were usual.
    const odd = (t: Date): number => {
      const week = Math.floor((TUE.getTime() - t.getTime()) / (7 * 24 * HOUR_MS));
      return week === 0 && t.getUTCDay() === 2 && t.getUTCHours() >= 21 ? 0 : dropped(TUE, 2)(t);
    };
    const r = await learnedKind.evaluate(config(), deps(TUE, series(28, TUE, odd)));
    expect(r.state).toBe("down");
    expect(r.reason).toContain("usual 40%");
  });

  it("is silent when an hour in the window has no reading", async () => {
    const read = series(21, TUE);
    const missing = Date.parse("2026-12-15T22:00:00Z");
    const r = await learnedKind.evaluate(
      config(),
      deps(TUE, (from, to) => {
        const res = read(from, to);
        return res.ok
          ? { ...res, points: res.points.filter((p) => p.hour.getTime() !== missing) }
          : res;
      }),
    );
    expect(r.state).toBe("silent");
    expect(r.reason).toMatch(/^No reading for Tue 21:00-23:00/);
  });

  it("does not call a stopped workload a drop, and is silent when the runtime is unknown", async () => {
    const c = config({ entity: undefined, container: "host-a/transcoder" });
    const read = series(21, TUE, dropped(TUE, 2));
    const stopped = await learnedKind.evaluate(
      c,
      deps(TUE, read, { workloadState: () => "not-running" }),
    );
    expect(stopped).toMatchObject({ state: "up", reason: "Not running, so not a drop" });
    const unknown = await learnedKind.evaluate(
      c,
      deps(TUE, read, { workloadState: () => "unknown" }),
    );
    expect(unknown.state).toBe("silent");
    const running = await learnedKind.evaluate(c, deps(TUE, read));
    expect(running.state).toBe("down");
  });

  it("is silent, with the reason, when the history source cannot be read", async () => {
    const r = await learnedKind.evaluate(
      config(),
      deps(TUE, () => ({
        ok: false,
        source: "history-example",
        reason: "history-example Unreachable: timed out",
      })),
    );
    expect(r).toMatchObject({
      state: "silent",
      reason: "History could not be read: history-example Unreachable: timed out",
      source: "history-example",
    });
  });

  it("gives the same answer when the clock is shifted inside the hour", async () => {
    const later = new Date(TUE.getTime() + 20 * 60_000);
    const a = await learnedKind.evaluate(config(), deps(TUE, series(21, TUE, dropped(TUE, 2))));
    const b = await learnedKind.evaluate(config(), deps(later, series(21, TUE, dropped(TUE, 2))));
    expect(b.reason).toBe(a.reason);
  });

  it("builds the baseline view from the same reading", async () => {
    const a = await analyseLearned(config(), deps(TUE, series(21, TUE, dropped(TUE, 2))));
    expect(a.baseline.byHourOfWeek).toHaveLength(168);
    // Tuesday 21:00 is week hour 24 + 24 + 21 - 24... : Monday is day 0, so Tuesday is day 1.
    expect(a.baseline.byHourOfWeek[24 + 21]?.value).toBe(40);
    expect(a.baseline.recent).toHaveLength(24);
    expect(a.baseline.recent.at(-1)).toMatchObject({
      hour: "2026-12-15T22:00:00.000Z",
      value: 1.2,
      baseline: 40,
    });
    expect(a.baseline.unit).toBe("%");
    expect(a.baseline.source).toBe("history-example");
  });
});
