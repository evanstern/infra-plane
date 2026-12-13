// Spec 108 T003: the forecast of a volume with too few local samples is fitted over the adapter's
// own history merged with the local samples; a port without history reports not enough data.
import { describe, expect, it } from "vitest";
import { createStorageService } from "../src/app/storage/service.js";
import type { StorageHistoryPoint } from "../src/ports/storage.js";
import { createMiniStore } from "./support/mini-store.js";
import { createStubStorage } from "./support/stub-storage.js";

const DAY = 86_400_000;
const GB = 1_000_000_000;
const T0 = Date.parse("2026-12-01T00:00:00Z");
const SUBJECT = "volume:pve-pools/pve-a/local-lvm";

const setup = async (history: boolean) => {
  const now = T0;
  const clock = () => new Date(now);
  const store = createMiniStore();
  const port = createStubStorage("pve-pools", {
    volumes: [
      {
        id: "pve-a/local-lvm",
        name: "pve-a/local-lvm",
        status: "normal",
        totalBytes: 1000 * GB,
        usedBytes: 600 * GB,
        at: clock(),
      },
    ],
  });
  port.caps = { volumes: true, shares: false, quotas: false, history };
  // 30 daily points rising 5 GB a day to the 600 GB now.
  const series: StorageHistoryPoint[] = [];
  for (let d = 30; d >= 0; d--) {
    series.push({
      at: new Date(now - d * DAY),
      usedBytes: 600 * GB - d * 5 * GB,
      totalBytes: 1000 * GB,
    });
  }
  // Hourly would be denser; a six-hourly series is enough for 24+ samples.
  for (let d = 30; d > 0; d--) {
    for (const h of [6, 12, 18]) {
      series.push({
        at: new Date(now - d * DAY + h * 3_600_000),
        usedBytes: 600 * GB - (d - h / 24) * 5 * GB,
        totalBytes: 1000 * GB,
      });
    }
  }
  port.history = series;
  // Three local samples, the newest at the same instant as a history point.
  for (const [i, d] of [2, 1, 0].entries()) {
    const at = new Date(now - d * DAY);
    await store.put("capacity-sample", {
      id: `local-${i}`,
      version: 1,
      createdAt: at,
      subject: SUBJECT,
      usedBytes: 600 * GB - d * 5 * GB + (d === 0 ? GB : 0),
      totalBytes: 1000 * GB,
      at: at.toISOString(),
    });
  }
  const svc = createStorageService({
    clock,
    store,
    instances: [port],
    probes: [],
    mounts: [],
    vms: { snapshot: () => ({ vms: [] }) },
    vmMetrics: () => [],
    intervalMs: 60_000,
    sampleEveryMs: 3_600_000,
    setTimer: () => ({}),
    clearTimer: () => {},
  });
  await svc.refreshNow();
  return { svc, port };
};

describe("forecast backfill from adapter history", () => {
  it("fits a forecast for a volume with 3 local samples and 30 days of history", async () => {
    const { svc, port } = await setup(true);
    const f = await svc.forecast(SUBJECT);
    expect(port.historyReads).toBe(1);
    expect(f.state).not.toBe("unknown");
    expect(f.slopeBytesPerDay).not.toBeNull();
    expect(f.samples).toBeGreaterThan(24);
    expect(f.spanDays).toBeGreaterThan(7);
    // 5 GB a day, 400 GB to go: about 80 days, inside the 90-day horizon.
    expect(f.state).toBe("filling");
  });

  it("lets the local sample win at an equal time", async () => {
    const { svc } = await setup(true);
    const f = await svc.forecast(SUBJECT);
    const atNow = f.points.filter((p) => p.at === new Date(T0).toISOString());
    expect(atNow).toHaveLength(1);
    expect(atNow[0]?.usedBytes).toBe(601 * GB);
  });

  it("reports not enough data without the history capability", async () => {
    const { svc, port } = await setup(false);
    const f = await svc.forecast(SUBJECT);
    expect(port.historyReads).toBe(0);
    expect(f.state).toBe("unknown");
    expect(f.slopeBytesPerDay).toBeNull();
  });

  it("falls back to the local samples when the history read fails", async () => {
    const { svc, port } = await setup(true);
    port.volumeHistory = async () => {
      throw new Error("down");
    };
    const f = await svc.forecast(SUBJECT);
    expect(f.state).toBe("unknown");
  });
});
