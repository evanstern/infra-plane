// Fixtures for the storage pages (spec 060): built to the contract types. Placeholders only.
import type { ForecastDetail, ShareDetail, ShareView, StorageReport } from "@infra-plane/contracts";

export const GB = 1_000_000_000;
const at = (d: number) => new Date(Date.UTC(2026, 11, 1) + d * 86_400_000).toISOString();

export const forecast = (over: Partial<ForecastDetail> = {}): ForecastDetail => ({
  subject: "share:nas-a/media",
  method: "linear",
  windowDays: 30,
  horizonDays: 90,
  samples: 3,
  spanDays: 12,
  slopeBytesPerDay: 10 * GB,
  fillDate: at(20),
  usedPct: 60,
  state: "filling",
  points: [0, 6, 12].map((d) => ({
    at: at(d),
    usedBytes: (100 + 10 * d) * GB,
    totalBytes: 400 * GB,
  })),
  ...over,
});

export const share = (over: Partial<ShareView> = {}): ShareView => ({
  key: "share:nas-a/media",
  instance: "nas-a",
  name: "media",
  volume: { id: "volume_1", name: "Volume 1", status: "normal" },
  protocols: ["nfs"],
  usedBytes: 220 * GB,
  quotaBytes: 400 * GB,
  capacity: "filling",
  fillDate: at(20),
  mounts: [
    {
      host: "app-01.example.internal",
      vm: 9001,
      mountPoint: "/mnt/media",
      mode: "ro",
      state: "stale",
      latencyMs: null,
      at: at(12),
    },
    {
      host: "app-02.example.internal",
      vm: null,
      mountPoint: "/mnt/media",
      mode: "rw",
      state: "ok",
      latencyMs: 4,
      at: at(12),
    },
  ],
  at: at(12),
  ...over,
});

export const detail = (over: Partial<ShareDetail> = {}): ShareDetail => ({
  share: share(),
  forecast: forecast(),
  ...over,
});

export const report = (over: Partial<StorageReport> = {}): StorageReport => ({
  subjects: [
    { ...share(), type: "share" },
    {
      ...share({
        key: "share:nas-b/scratch",
        instance: "nas-b",
        name: "scratch",
        mounts: [],
        capacity: "ok",
        fillDate: null,
      }),
      type: "share",
    },
    {
      type: "volume",
      key: "volume:nas-a/volume_1",
      instance: "nas-a",
      name: "Volume 1",
      status: "normal",
      usedBytes: 3200 * GB,
      totalBytes: 8000 * GB,
      capacity: "full",
      fillDate: null,
      at: at(12),
    },
    {
      type: "vm-disk",
      key: "vm:9001/disk",
      vm: 9001,
      name: "demo-web",
      usedBytes: 8 * GB,
      totalBytes: 20 * GB,
      capacity: "unknown",
      fillDate: null,
      at: at(12),
    },
  ],
  instances: [
    {
      name: "nas-a",
      kind: "fake",
      capabilities: { volumes: true, shares: true, quotas: true },
      reachable: true,
      lastReadAt: at(12),
      error: null,
      lastScanAt: at(12),
      nextScanAt: at(13),
      scanning: false,
      accessMode: "admin",
      account: "infra-plane-ro",
      shareCount: 3,
      hiddenCount: 0,
    },
    {
      name: "nas-b",
      kind: "fake",
      capabilities: { volumes: true, shares: true, quotas: true },
      reachable: false,
      lastReadAt: at(11),
      error: "Unreachable",
      lastScanAt: at(11),
      nextScanAt: at(13),
      scanning: false,
      accessMode: "fileStation",
      account: "infra-plane-ro",
      shareCount: 3,
      hiddenCount: 0,
    },
  ],
  readAt: at(12),
  ...over,
});
