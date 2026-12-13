// T011: the detector kind registry and the three kinds (spec 059, research R6).
import type { DetectorConfig } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import { activitySubjectOf } from "../src/app/detectors/kinds/activity.js";
import { heartbeatGraceSec } from "../src/app/detectors/kinds/heartbeat.js";
import {
  type CpuSample,
  DETECTOR_KINDS,
  type DetectorDeps,
  detectorKindOf,
} from "../src/app/detectors/kinds.js";

const T0 = Date.parse("2026-12-11T10:00:00.000Z");
const MIN = 60_000;
const at = (ms: number) => new Date(T0 + ms);

const deps = (over: Partial<DetectorDeps> = {}, nowMs = 0): DetectorDeps => ({
  now: at(nowMs),
  startedAt: at(0),
  lastPing: async () => null,
  samples: () => [],
  workloadState: () => "running",
  expiry: async () => null,
  newestEvent: async () => ({ at: null, unreachable: false }),
  timeZone: "UTC",
  history: async () => ({ ok: false, source: null, reason: "no history" }),
  ...over,
});

describe("registry", () => {
  it("holds one module per kind, each with a schema that parses its own declaration", () => {
    expect(Object.keys(DETECTOR_KINDS).sort()).toEqual([
      "activity",
      "expiry",
      "freshness",
      "heartbeat",
      "learned",
    ]);
    const hb = { name: "cron", kind: "heartbeat" as const, every: "1h" };
    expect(detectorKindOf(hb).schema.safeParse(hb).success).toBe(true);
    expect(DETECTOR_KINDS.heartbeat.schema.safeParse({ ...hb, every: "soon" }).success).toBe(false);
  });
});

describe("heartbeat", () => {
  const cfg = { name: "cron", kind: "heartbeat" as const, every: "1h", grace: "15m" };
  const run = (last: Date | null, nowMs: number) =>
    DETECTOR_KINDS.heartbeat.evaluate(cfg, deps({ lastPing: async () => last }, nowMs));

  it("is up within every + grace of the last ping", async () => {
    const r = await run(at(0), 74 * MIN);
    expect(r.state).toBe("up");
    expect(r.since).toEqual(at(0));
  });

  it("is down after every + grace, saying since when, with the deadline as its start", async () => {
    const r = await run(at(0), 76 * MIN);
    expect(r.state).toBe("down");
    expect(r.reason).toBe("No heartbeat since 2026-12-11T10:00:00.000Z");
    expect(r.since).toEqual(at(75 * MIN));
  });

  it("is silent, not up, when it never pinged and the detector is older than every + grace", async () => {
    expect((await run(null, 10 * MIN)).state).toBe("up");
    const r = await run(null, 76 * MIN);
    expect(r.state).toBe("silent");
    expect(r.reason).toContain("Never pinged");
  });

  it("defaults grace to 10% of the period, at least a minute", () => {
    expect(heartbeatGraceSec(3600, undefined)).toBe(360);
    expect(heartbeatGraceSec(300, undefined)).toBe(60);
    expect(heartbeatGraceSec(3600, "15m")).toBe(900);
  });

  it("publishes its parameters without the sender", () => {
    expect(DETECTOR_KINDS.heartbeat.params({ ...cfg, token: "uptime" })).toEqual({
      every: "1h",
      grace: "15m",
    });
  });
});

describe("freshness", () => {
  const cfg = {
    name: "nightly",
    kind: "freshness" as const,
    entity: "vm:105",
    event: "backup.run" as const,
    within: "26h",
  };
  const H = 60 * MIN;
  const run = (found: { at: Date | null; unreachable: boolean }, nowMs: number) =>
    DETECTOR_KINDS.freshness.evaluate(cfg, deps({ newestEvent: async () => found }, nowMs));

  it("is up when the newest event is within the window", async () => {
    const r = await run({ at: at(0), unreachable: false }, 25 * H);
    expect(r.state).toBe("up");
  });

  it("is down with the time of the newest event when it is older", async () => {
    const r = await run({ at: at(0), unreachable: false }, 27 * H);
    expect(r).toMatchObject({
      state: "down",
      reason: "No backup.run for vm:105 since 2026-12-11T10:00:00.000Z",
      since: at(26 * H),
    });
  });

  it("is down when there has never been one", async () => {
    const r = await run({ at: null, unreachable: false }, MIN);
    expect(r).toMatchObject({ state: "down", reason: "No backup.run for vm:105 recorded" });
  });

  it("is silent, never up, when a source could not be read and nothing recent is known", async () => {
    expect((await run({ at: null, unreachable: true }, MIN)).state).toBe("silent");
    expect((await run({ at: at(0), unreachable: true }, 27 * H)).state).toBe("silent");
    expect((await run({ at: at(26 * H), unreachable: true }, 27 * H)).state).toBe("up");
  });

  it("asks for the declared kind and entity", async () => {
    let asked: [string, string] | null = null;
    await DETECTOR_KINDS.freshness.evaluate(
      cfg,
      deps({
        newestEvent: async (k, e) => {
          asked = [k, e];
          return { at: null, unreachable: false };
        },
      }),
    );
    expect(asked).toEqual(["backup.run", "vm:105"]);
  });
});

describe("activity", () => {
  const cfg: Extract<DetectorConfig, { kind: "activity" }> = {
    name: "transcoder",
    kind: "activity" as const,
    container: "media/transcoder",
    metric: "cpu" as const,
    floorPct: 1,
    window: "30m",
  };
  /** One sample a minute from `from` to `to` minutes, all at `pct`. */
  const ring = (from: number, to: number, pct: number | null): CpuSample[] =>
    Array.from({ length: to - from + 1 }, (_, i) => ({ at: at((from + i) * MIN), pct }));
  const run = (
    samples: CpuSample[],
    nowMs: number,
    state: DetectorDeps["workloadState"] = () => "running",
    c = cfg,
  ) =>
    DETECTOR_KINDS.activity.evaluate(
      c,
      deps({ samples: () => samples, workloadState: state }, nowMs),
    );

  it("is down when the window is full, every sample is below the floor and the workload runs", async () => {
    const r = await run(ring(0, 30, 0.2), 30 * MIN);
    expect(r).toMatchObject({
      state: "down",
      reason: "Idle for 30 min (CPU below 1%)",
      since: at(0),
    });
  });

  it("is up when any sample in the window reaches the floor", async () => {
    const samples = [...ring(0, 14, 0.2), ...ring(15, 15, 5), ...ring(16, 30, 0.2)];
    expect((await run(samples, 30 * MIN)).state).toBe("up");
  });

  it("is silent while the window is not full yet, or has one sample", async () => {
    const r = await run(ring(0, 20, 0.2), 20 * MIN);
    expect(r.state).toBe("silent");
    expect(r.reason).toContain("Collecting");
    expect((await run([], 0)).reason).toContain("no sample");
  });

  it("is silent when the metric is absent", async () => {
    expect((await run(ring(0, 30, null), 30 * MIN)).state).toBe("silent");
    const mixed = [...ring(0, 10, 0.2), ...ring(11, 30, null).slice(0, 19), ...ring(30, 30, 0.2)];
    expect((await run(mixed, 30 * MIN)).state).toBe("silent");
  });

  it("is not down for a workload that is not running, and silent when its state is unknown", async () => {
    const idle = ring(0, 30, 0.2);
    const stopped = await run(idle, 30 * MIN, () => "not-running");
    expect(stopped.state).toBe("up");
    expect(stopped.reason).toContain("not idle");
    expect((await run(idle, 30 * MIN, () => "unknown")).state).toBe("silent");
  });

  it("does not ask the runtime about a host", async () => {
    const { container: _c, ...rest } = cfg;
    const host = { ...rest, host: "docker-example-01" };
    const r = await run(ring(0, 30, 0.2), 30 * MIN, () => "not-running", host);
    expect(r.state).toBe("down");
  });

  it("is silent when the declaration names nothing it can sample", async () => {
    const { container: _c, ...rest } = cfg;
    const odd = { ...rest, entity: "vm:105" as const };
    expect((await run(ring(0, 30, 0.2), 30 * MIN, () => "running", odd)).state).toBe("silent");
  });

  it("reads the subject from a container, a host or an entity", () => {
    expect(activitySubjectOf({ container: "media/transcoder" })?.key).toBe(
      "container:media/transcoder",
    );
    expect(activitySubjectOf({ host: "h1" })?.key).toBe("host:h1");
    expect(activitySubjectOf({ entity: "workload:h1/abc" })).toMatchObject({
      type: "workload",
      host: "h1",
      name: "abc",
    });
    expect(activitySubjectOf({ entity: "host:h1" })?.type).toBe("host");
    expect(activitySubjectOf({ container: "nohost" })).toBeNull();
    expect(activitySubjectOf({})).toBeNull();
  });
});
