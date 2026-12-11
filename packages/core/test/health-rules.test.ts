// T009: check state and finding rules (spec 045, research R5 and R6).
import { describe, expect, it } from "vitest";
import {
  containerState,
  DEFAULT_THRESHOLDS,
  diskFinding,
  evaluateCheck,
  logsUncappedFinding,
  resolveThresholds,
  sourceCheckFindings,
} from "../src/app/health-rules.js";
import type { CheckResult, SourceCheck } from "../src/ports/check-source.js";

const NOW = new Date("2026-12-11T12:00:00.000Z");
const MIN = 60_000;
const DAY = 86_400_000;

/** Newest first, one char each, spaced `intervalSec` apart; the newest is `ageMs` old. */
const results = (pattern: string, intervalSec = 60, ageMs = 10_000): CheckResult[] =>
  [...pattern].map((ch, i) => ({
    at: new Date(NOW.getTime() - ageMs - i * intervalSec * 1000),
    success: ch === "+",
    durationMs: 5,
    failedConditions: ch === "+" ? [] : ["[STATUS] == 200"],
    error: null,
  }));
const at = (r: readonly CheckResult[], i: number): Date => (r[i] as CheckResult).at;
const th = DEFAULT_THRESHOLDS;

describe("thresholds", () => {
  it("defaults and partial overrides", () => {
    expect(th).toMatchObject({
      downAfter: 2,
      flapChanges: 4,
      silentIntervals: 3,
      neverFailsDays: 30,
      diskWarn: 80,
      diskCrit: 90,
    });
    expect(resolveThresholds({ downAfter: 3, diskWarn: 70 })).toEqual({
      ...th,
      downAfter: 3,
      diskWarn: 70,
    });
    expect(resolveThresholds(undefined)).toEqual(th);
  });
});

describe("evaluateCheck", () => {
  it("up, with since at the first result of the run of successes", () => {
    const r = results("++++++");
    expect(evaluateCheck(r, 60, NOW, th)).toEqual({ state: "up", since: at(r, 5) });
  });

  it("up since the run that began after the last failure", () => {
    const r = results("+++-+++");
    expect(evaluateCheck(r, 60, NOW, th)).toEqual({ state: "up", since: at(r, 2) });
  });

  it("down after N consecutive failures, since the first failure of the run", () => {
    const r = results("--+++++");
    expect(evaluateCheck(r, 60, NOW, th)).toEqual({ state: "down", since: at(r, 1) });
  });

  it("one failure is not down at the default threshold, and is up", () => {
    const r = results("-+++++");
    expect(evaluateCheck(r, 60, NOW, th).state).toBe("up");
  });

  it("downAfter is configurable", () => {
    expect(
      evaluateCheck(results("--+++"), 60, NOW, resolveThresholds({ downAfter: 3 })).state,
    ).toBe("up");
    expect(
      evaluateCheck(results("---++"), 60, NOW, resolveThresholds({ downAfter: 3 })).state,
    ).toBe("down");
    expect(evaluateCheck(results("-+++"), 60, NOW, resolveThresholds({ downAfter: 1 })).state).toBe(
      "down",
    );
  });

  it("flapping: at least 4 state changes in the last 20 results", () => {
    const r = results("+-+-++++++++++++++++");
    // 4 changes in the first 5; the rest are all successes.
    const e = evaluateCheck(r, 60, NOW, th);
    expect(e.state).toBe("flapping");
    expect(e.since).toEqual(at(r, 19));
  });

  it("three changes are not flapping; changes older than 20 results do not count", () => {
    expect(evaluateCheck(results("+-+-----"), 60, NOW, th).state).toBe("up");
    const old = results(`${"+".repeat(20)}-+-+-+`);
    expect(evaluateCheck(old, 60, NOW, th).state).toBe("up");
  });

  it("flapChanges is configurable", () => {
    expect(
      evaluateCheck(results("+-+-----"), 60, NOW, resolveThresholds({ flapChanges: 3 })).state,
    ).toBe("flapping");
  });

  it("down wins over flapping", () => {
    expect(evaluateCheck(results("--+-+-+-+"), 60, NOW, th).state).toBe("down");
  });

  it("silent: no result for more than 3 intervals", () => {
    const r = results("++++", 60, 4 * MIN);
    expect(evaluateCheck(r, 60, NOW, th)).toEqual({
      state: "silent",
      since: new Date(at(r, 0).getTime() + 3 * MIN),
    });
    expect(evaluateCheck(results("++++", 60, 2 * MIN), 60, NOW, th).state).toBe("up");
  });

  it("silent uses 15 minutes when the interval is unknown", () => {
    expect(evaluateCheck(results("+++", 60, 16 * MIN), null, NOW, th).state).toBe("silent");
    expect(evaluateCheck(results("+++", 60, 14 * MIN), null, NOW, th).state).toBe("up");
  });

  it("silentIntervals is configurable", () => {
    expect(
      evaluateCheck(results("+++", 60, 4 * MIN), 60, NOW, resolveThresholds({ silentIntervals: 5 }))
        .state,
    ).toBe("up");
  });

  it("silent wins over a failing history; a check with no result at all is silent", () => {
    expect(evaluateCheck(results("--", 60, 10 * MIN), 60, NOW, th).state).toBe("silent");
    expect(evaluateCheck([], 60, NOW, th)).toEqual({ state: "silent", since: null });
  });
});

describe("containerState", () => {
  it("unhealthy is down, starting is up with a note, healthy is up", () => {
    expect(containerState("unhealthy")).toEqual({
      state: "down",
      note: "container health check failing",
    });
    expect(containerState("starting")).toEqual({
      state: "up",
      note: "container health check still starting",
    });
    expect(containerState("healthy")).toEqual({ state: "up", note: null });
  });
});

const check = (over: Partial<SourceCheck> = {}): SourceCheck => ({
  id: "c1",
  group: "g",
  name: "n",
  kind: "http",
  intervalSec: 60,
  results: results("+++"),
  ...over,
});

describe("source check findings", () => {
  const find = (
    c: SourceCheck,
    state: "up" | "down" | "flapping" | "silent",
    entity: string | null,
  ) => sourceCheckFindings({ check: c, checkId: "s:c1", entity, state, now: NOW, thresholds: th });

  it("silent: a warning naming the quiet time", () => {
    const f = find(check({ results: results("+++", 60, 20 * MIN) }), "silent", "vm:9001");
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({
      id: "silent:s:c1",
      kind: "silent",
      severity: "warning",
      entity: "vm:9001",
      checkId: "s:c1",
    });
    expect(f[0]?.reason).toMatch(/no result/i);
    expect(f[0]?.reason).not.toContain("\n");
  });

  it("never-fails: 30 days of clean history on a reachability-only check", () => {
    const sparse = results("+".repeat(40), 86_400);
    const f = find(check({ intervalSec: 86_400, results: sparse }), "up", "vm:9001");
    expect(f.map((x) => x.kind)).toEqual(["never-fails"]);
    expect(f[0]?.severity).toBe("warning");
    const tcp = find(check({ kind: "tcp", intervalSec: 86_400, results: sparse }), "up", "vm:9001");
    expect(tcp.map((x) => x.kind)).toEqual(["never-fails"]);
  });

  it("never-fails is not evaluated with under 30 days of history, a failure, or a richer kind", () => {
    expect(find(check({ results: results("+".repeat(50)) }), "up", "vm:9001")).toEqual([]);
    expect(
      find(check({ results: results(`+${"+".repeat(38)}-+`, 86_400) }), "up", "vm:9001"),
    ).toEqual([]);
    expect(
      find(check({ kind: "dns", results: results("+".repeat(40), 86_400) }), "up", "vm:9001"),
    ).toEqual([]);
    expect(find(check({ results: results("+".repeat(29), 86_400) }), "up", "vm:9001")).toEqual([]);
  });

  it("never-fails threshold is configurable", () => {
    const f = sourceCheckFindings({
      check: check({ results: results("+".repeat(10), 86_400) }),
      checkId: "s:c1",
      entity: "vm:9001",
      state: "up",
      now: NOW,
      thresholds: resolveThresholds({ neverFailsDays: 7 }),
    });
    expect(f.map((x) => x.kind)).toEqual(["never-fails"]);
  });

  it("misconfigured: cannot be placed", () => {
    const f = find(check(), "up", null);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({
      id: "misconfigured:s:c1",
      kind: "misconfigured",
      entity: null,
      checkId: "s:c1",
    });
  });

  it("misconfigured: every result errors before conditions run", () => {
    const errored = results("----").map((r) => ({
      ...r,
      failedConditions: [],
      error: "no such host",
    }));
    const f = find(check({ results: errored }), "down", "vm:9001");
    expect(f.map((x) => x.kind)).toEqual(["misconfigured"]);
    // A failing condition with an error text is a real failure, not a misconfiguration.
    const real = results("----").map((r) => ({ ...r, error: "timeout" }));
    expect(find(check({ results: real }), "down", "vm:9001")).toEqual([]);
  });

  it("an unplaced, erroring check is one misconfigured finding with both reasons", () => {
    const errored = results("--").map((r) => ({ ...r, failedConditions: [], error: "bad url" }));
    const f = find(check({ results: errored }), "down", null);
    expect(f).toHaveLength(1);
    expect(f[0]?.reason).toMatch(/placed/);
    expect(f[0]?.reason).toMatch(/error/);
  });

  it("reasons never carry the monitor's error text", () => {
    const errored = results("--").map((r) => ({
      ...r,
      failedConditions: [],
      error: "lookup secret-token-123 failed",
    }));
    const f = find(check({ results: errored }), "down", "vm:9001");
    expect(f[0]?.reason).not.toContain("secret-token-123");
  });
});

describe("disk and log findings", () => {
  it("disk pressure: 80 warning, 90 critical, below nothing, null nothing", () => {
    const f = (pct: number | null) =>
      diskFinding({ source: "m", name: "h1", entity: "vm:9001", diskPct: pct, thresholds: th });
    expect(f(79.9)).toBeNull();
    expect(f(null)).toBeNull();
    expect(f(80)).toMatchObject({
      kind: "disk-pressure",
      severity: "warning",
      entity: "vm:9001",
      checkId: null,
    });
    expect(f(89.99)?.severity).toBe("warning");
    expect(f(90)?.severity).toBe("critical");
    expect(f(90)?.reason).toContain("90");
    expect(f(90)?.id).toBe("disk-pressure:m:h1");
  });

  it("disk thresholds are configurable", () => {
    const t = resolveThresholds({ diskWarn: 60, diskCrit: 70 });
    expect(
      diskFinding({ source: "m", name: "h", entity: null, diskPct: 65, thresholds: t })?.severity,
    ).toBe("warning");
    expect(
      diskFinding({ source: "m", name: "h", entity: null, diskPct: 71, thresholds: t })?.severity,
    ).toBe("critical");
  });

  it("logs-uncapped: only when the runtime says there is no cap", () => {
    const w = { host: "h", id: "c1", name: "web", stack: "shop" };
    expect(logsUncappedFinding({ ...w, logCap: { maxBytes: null } }, null)).toMatchObject({
      id: "logs-uncapped:h/c1",
      kind: "logs-uncapped",
      severity: "warning",
      entity: "workload:h/c1",
      checkId: null,
    });
    expect(logsUncappedFinding({ ...w, logCap: { maxBytes: 10_000_000 } }, null)).toBeNull();
    expect(logsUncappedFinding({ ...w, logCap: null }, null)).toBeNull();
    expect(logsUncappedFinding({ ...w }, null)).toBeNull();
    expect(logsUncappedFinding({ ...w, logCap: { maxBytes: null } }, "runtime:h/c1")?.checkId).toBe(
      "runtime:h/c1",
    );
  });
});
