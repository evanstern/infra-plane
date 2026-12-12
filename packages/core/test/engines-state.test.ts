// Spec 082 D3: an engine's state and latency, derived from its recorded searches.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENGINE_STATE_RULES,
  deriveEngineState,
  latencyOf,
  type SearchSample,
} from "../src/app/engines/state.js";

const ok = (ms: number): SearchSample => ({ outcome: "ok", ms });
const failed: SearchSample = { outcome: "failed", ms: 10 };
const late: SearchSample = { outcome: "timed-out", ms: 3000 };
const DEADLINE = 3000;

describe("deriveEngineState", () => {
  it("is not-searched before any search", () => {
    expect(deriveEngineState([], DEADLINE)).toBe("not-searched");
  });

  it("is unreachable when the last 3 searches all failed or timed out", () => {
    expect(deriveEngineState([failed, late, failed], DEADLINE)).toBe("unreachable");
    // newest first: one success among the last three keeps it reachable
    expect(deriveEngineState([failed, ok(50), failed], DEADLINE)).toBe("reachable");
    // fewer than 3 searches cannot be unreachable
    expect(deriveEngineState([failed, failed], DEADLINE)).toBe("reachable");
  });

  it("is slow when the median of the last 10 is over half the deadline", () => {
    const slow = [ok(2000), ok(2000), ok(2000), ok(100)];
    expect(deriveEngineState(slow, DEADLINE)).toBe("slow");
    // exactly half is not over half
    expect(deriveEngineState([ok(1500), ok(1500)], DEADLINE)).toBe("reachable");
  });

  it("looks only at the last 10 searches for slowness", () => {
    const recentFast = Array.from({ length: 6 }, () => ok(50));
    const olderSlow = Array.from({ length: 20 }, () => ok(2900));
    expect(deriveEngineState([...recentFast, ...olderSlow], DEADLINE)).toBe("reachable");
  });

  it("takes both limits from one config object", () => {
    const rules = { unreachableAfter: 2, slowFraction: 0.1, slowWindow: 3 };
    expect(deriveEngineState([failed, failed], DEADLINE, rules)).toBe("unreachable");
    expect(deriveEngineState([ok(400), ok(400), ok(400)], DEADLINE, rules)).toBe("slow");
    expect(DEFAULT_ENGINE_STATE_RULES).toEqual({
      unreachableAfter: 3,
      slowFraction: 0.5,
      slowWindow: 10,
    });
  });
});

describe("latencyOf", () => {
  it("gives null for none", () => {
    expect(latencyOf([])).toEqual({ medianMs: null, p95Ms: null });
  });

  it("gives the median and the nearest-rank 95th percentile", () => {
    const values = Array.from({ length: 20 }, (_, i) => (i + 1) * 10);
    expect(latencyOf(values)).toEqual({ medianMs: 105, p95Ms: 190 });
    expect(latencyOf([40])).toEqual({ medianMs: 40, p95Ms: 40 });
  });
});
