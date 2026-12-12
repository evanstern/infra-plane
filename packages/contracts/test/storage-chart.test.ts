import { describe, expect, it } from "vitest";
import {
  chartPayloadSchema,
  type ForecastDetail,
  storageBytesText,
  storageChart,
} from "../src/index.js";

const GB = 1_000_000_000;
const at = (d: number) => new Date(Date.UTC(2026, 11, 1) + d * 86_400_000).toISOString();

const detail = (over: Partial<ForecastDetail> = {}): ForecastDetail => ({
  subject: "share:nas-a/media",
  method: "linear",
  windowDays: 30,
  horizonDays: 90,
  samples: 3,
  spanDays: 2,
  slopeBytesPerDay: 10 * GB,
  fillDate: at(12),
  usedPct: 80,
  state: "filling",
  points: [0, 1, 2].map((d) => ({
    at: at(d),
    usedBytes: (100 + 10 * d) * GB,
    totalBytes: 200 * GB,
  })),
  ...over,
});

describe("storageChart", () => {
  it("draws the samples, a dashed forecast to the fill date and the total as threshold", () => {
    const c = storageChart(detail());
    expect(c && chartPayloadSchema.safeParse(c).success).toBe(true);
    expect(c?.series.map((s) => s.label)).toEqual(["Used", "Forecast"]);
    expect(c?.series[1]?.points.at(-1)).toEqual({ t: at(12), v: 200 });
    expect(c?.threshold).toEqual({ label: "Total", value: 200 });
    expect(c?.lastValueText).toBe("120 GB of 200 GB used (60%)");
  });

  it("keeps the forecast on the samples' clock: its points are real timestamps, last sample to fill date", () => {
    const f = storageChart(detail())?.series[1]?.points ?? [];
    expect(f[0]?.t).toBe(at(2));
    expect(Date.parse(f.at(-1)?.t ?? "") - Date.parse(f[0]?.t ?? "")).toBe(10 * 86_400_000);
  });

  it("has no forecast series without a fill date, and no chart without samples", () => {
    expect(storageChart(detail({ fillDate: null, slopeBytesPerDay: null }))?.series).toHaveLength(
      1,
    );
    expect(storageChart(detail({ points: [] }))).toBeNull();
  });

  it("names bytes in decimal units", () => {
    expect(storageBytesText(1500 * GB)).toBe("1.5 TB");
    expect(storageBytesText(30 * GB)).toBe("30 GB");
  });
});
