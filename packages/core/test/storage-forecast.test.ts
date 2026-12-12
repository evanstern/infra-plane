// T008: the capacity forecast (spec 060, research R5): least squares of used bytes on time over
// the window, with a minimum history, and the Capacity state it gives.
import { describe, expect, it } from "vitest";
import { DEFAULT_FORECAST, forecastOf, type SamplePoint } from "../src/app/storage/forecast.js";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const GB = 1_000_000_000;
const NOW = new Date("2026-12-01T00:00:00Z");

/** Hourly samples over the last `days`, rising `perDay` bytes a day from `startUsed`. */
const linear = (days: number, startUsed: number, perDay: number, total: number): SamplePoint[] => {
  const out: SamplePoint[] = [];
  for (let h = days * 24; h >= 0; h--) {
    const at = new Date(NOW.getTime() - h * HOUR);
    const age = (NOW.getTime() - at.getTime()) / DAY;
    out.push({ at, usedBytes: startUsed + perDay * (days - age), totalBytes: total });
  }
  return out;
};

describe("forecastOf", () => {
  it("dates the fill of a synthetic linear series within a day (SC-002)", () => {
    // 100 GB at day 0, 2 GB a day; 30 days in it holds 160 GB of 200 GB: 20 days to go.
    const f = forecastOf("share:nas-a/media", linear(30, 100 * GB, 2 * GB, 200 * GB), NOW);
    expect(f.state).toBe("filling");
    expect(f.method).toBe("linear");
    expect(f.slopeBytesPerDay).toBeCloseTo(2 * GB, -6);
    const expected = NOW.getTime() + 20 * DAY;
    const got = Date.parse(f.fillDate as string);
    expect(Math.abs(got - expected)).toBeLessThan(DAY);
    expect(f.samples).toBe(30 * 24 + 1);
    expect(f.spanDays).toBeCloseTo(30, 5);
    expect(f.usedPct).toBeCloseTo(80, 5);
    expect(f.windowDays).toBe(30);
    expect(f.horizonDays).toBe(90);
  });

  it("is ok when the fill date lies beyond the horizon", () => {
    const f = forecastOf("share:nas-a/media", linear(30, 100 * GB, 0.1 * GB, 1000 * GB), NOW);
    expect(f.state).toBe("ok");
    expect(f.fillDate).not.toBeNull();
    expect(Date.parse(f.fillDate as string)).toBeGreaterThan(NOW.getTime() + 90 * DAY);
  });

  it("has no fill date for a flat or falling series", () => {
    const flat = forecastOf("share:a/b", linear(30, 100 * GB, 0, 200 * GB), NOW);
    expect(flat.slopeBytesPerDay).toBeCloseTo(0, 3);
    expect(flat.fillDate).toBeNull();
    expect(flat.state).toBe("ok");
    const falling = forecastOf("share:a/b", linear(30, 150 * GB, -1 * GB, 200 * GB), NOW);
    expect(falling.fillDate).toBeNull();
    expect(falling.state).toBe("ok");
  });

  it("is unknown without 7 days of span or 24 samples", () => {
    const short = forecastOf("share:a/b", linear(5, 100 * GB, 2 * GB, 200 * GB), NOW);
    expect(short.state).toBe("unknown");
    expect(short.fillDate).toBeNull();
    expect(short.slopeBytesPerDay).toBeNull();
    const sparse: SamplePoint[] = [0, 8, 16, 24].map((d) => ({
      at: new Date(NOW.getTime() - d * DAY),
      usedBytes: 10 * GB,
      totalBytes: 100 * GB,
    }));
    const f = forecastOf("share:a/b", sparse, NOW);
    expect(f.state).toBe("unknown");
    expect(f.samples).toBe(4);
    expect(f.spanDays).toBeCloseTo(24, 5);
    expect(f.usedPct).toBeCloseTo(10, 5);
  });

  it("is unknown with no samples at all", () => {
    const f = forecastOf("share:a/b", [], NOW);
    expect(f).toMatchObject({ state: "unknown", samples: 0, spanDays: 0, usedPct: null });
  });

  it("is full at 95 percent used, whatever the history", () => {
    const f = forecastOf(
      "volume:nas-a/volume1",
      [{ at: NOW, usedBytes: 96 * GB, totalBytes: 100 * GB }],
      NOW,
    );
    expect(f.state).toBe("full");
    expect(f.usedPct).toBeCloseTo(96, 5);
    const g = forecastOf("share:a/b", linear(30, 90 * GB, 0.2 * GB, 100 * GB), NOW);
    expect(g.state).toBe("full");
  });

  it("uses only the window, newest data", () => {
    // Flat for 60 days, then rising for the last 30: the window sees only the rise.
    const old = linear(60, 50 * GB, 0, 200 * GB).map((p) => ({
      ...p,
      at: new Date(p.at.getTime() - 30 * DAY - HOUR),
    }));
    const f = forecastOf("share:a/b", [...old, ...linear(30, 50 * GB, 1 * GB, 200 * GB)], NOW);
    expect(f.slopeBytesPerDay).toBeCloseTo(1 * GB, -6);
    expect(f.samples).toBe(30 * 24 + 1);
  });

  it("gives no fill date when a near-flat slope crosses past the last representable date", () => {
    const pts = linear(30, 100 * GB, 0, 200 * GB).map((p, i) => ({
      ...p,
      usedBytes: p.usedBytes + i * 1e-3,
    }));
    const f = forecastOf("share:nas-a/media", pts, NOW);
    expect(f.fillDate).toBeNull();
    expect(f.state).toBe("ok");
  });

  it("honours custom options", () => {
    const f = forecastOf("share:a/b", linear(10, 10 * GB, 1 * GB, 100 * GB), NOW, {
      ...DEFAULT_FORECAST,
      windowDays: 10,
      minDays: 5,
      horizonDays: 200,
    });
    expect(f.state).toBe("filling");
    expect(f.windowDays).toBe(10);
    expect(f.horizonDays).toBe(200);
  });

  it("ignores samples after now and a zero total", () => {
    const f = forecastOf("share:a/b", [{ at: NOW, usedBytes: 5, totalBytes: 0 }], NOW);
    expect(f.usedPct).toBeNull();
    expect(f.state).toBe("unknown");
  });
});
