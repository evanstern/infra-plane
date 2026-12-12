// Demo data for the fake storage (spec 060 quickstart): two instances and five shares, plus a
// seeded capacity history. One share (`nas-a/media`, 2 TB quota) rises to fill in about 40 days.
// Names are placeholders (ADR-0002).
import { createFakeStorage, type FakeStorage } from "./storage.js";

const GB = 1_000_000_000;
const TB = 1000 * GB;

export interface DemoStorage {
  readonly instances: readonly FakeStorage[];
  /** The shares the demo declares: one the read account cannot see (spec 082). */
  readonly declared: readonly {
    readonly instance: string;
    readonly name: string;
    readonly note: string;
  }[];
}

export const createDemoStorage = (opts: { clock?: () => Date } = {}): DemoStorage => {
  const base = opts.clock ? { clock: opts.clock } : {};
  const nasA = createFakeStorage({
    ...base,
    instance: "nas-a",
    kind: "fake",
    volumes: [
      { id: "volume_1", name: "Volume 1", totalBytes: 8 * TB, usedBytes: 3 * TB + 200 * GB },
    ],
    shares: [
      {
        name: "media",
        volumeId: "volume_1",
        protocols: ["nfs"],
        usedBytes: 1500 * GB,
        quotaBytes: 2 * TB,
      },
      { name: "data", volumeId: "volume_1", protocols: ["nfs", "smb"], usedBytes: 600 * GB },
    ],
  });
  const nasB = createFakeStorage({
    ...base,
    instance: "nas-b",
    kind: "fake",
    // A plain reader: it lists only the folders it may read, and `downloads` is not one of them.
    accessMode: "fileStation",
    account: "infra-plane-ro",
    volumes: [
      { id: "volume_1", name: "Volume 1", totalBytes: 4 * TB, usedBytes: 1 * TB + 100 * GB },
    ],
    shares: [
      { name: "backups", volumeId: "volume_1", protocols: ["nfs"], usedBytes: 900 * GB },
      { name: "photos", volumeId: "volume_1", protocols: ["smb"], usedBytes: 150 * GB },
      { name: "scratch", volumeId: "volume_1", protocols: ["nfs"], usedBytes: 30 * GB },
      // On the NAS but hidden from the read account; the demo declares it (spec 082 D7).
      {
        name: "downloads",
        volumeId: "volume_1",
        protocols: ["smb"],
        usedBytes: 80 * GB,
        hidden: true,
      },
    ],
  });
  return {
    instances: [nasA, nasB],
    declared: [
      { instance: "nas-b", name: "downloads", note: "Expected here; added for the demo." },
    ],
  };
};

export interface DemoSample {
  /** A share key, or `volume:<instance>/<id>`. */
  readonly subject: string;
  readonly usedBytes: number;
  readonly totalBytes: number;
  readonly at: Date;
}

interface Series {
  readonly subject: string;
  readonly totalBytes: number;
  /** Used bytes now. */
  readonly nowBytes: number;
  /** Growth per day, bytes (may be 0 or negative). */
  readonly perDay: number;
}

// Totals are the share's quota or its volume's size, as the forecast uses them (spec 060 edge case).
const SERIES: readonly Series[] = [
  // Rises 12.5 GB a day to its 2 TB quota: 40 days to fill.
  { subject: "share:nas-a/media", totalBytes: 2 * TB, nowBytes: 1500 * GB, perDay: 12.5 * GB },
  { subject: "share:nas-a/data", totalBytes: 8 * TB, nowBytes: 600 * GB, perDay: 1 * GB },
  { subject: "share:nas-b/backups", totalBytes: 4 * TB, nowBytes: 900 * GB, perDay: 2 * GB },
  { subject: "share:nas-b/photos", totalBytes: 4 * TB, nowBytes: 150 * GB, perDay: 0.2 * GB },
  { subject: "share:nas-b/scratch", totalBytes: 4 * TB, nowBytes: 30 * GB, perDay: 0 },
  { subject: "volume:nas-a/volume_1", totalBytes: 8 * TB, nowBytes: 3200 * GB, perDay: 14 * GB },
  { subject: "volume:nas-b/volume_1", totalBytes: 4 * TB, nowBytes: 1100 * GB, perDay: 2.5 * GB },
];

/**
 * Samples every `everyHours` hours for `days` days up to `now` (oldest first), for every demo
 * share and volume. A small deterministic ripple keeps the line from being perfectly straight.
 */
export const demoCapacityHistory = (opts: {
  now: Date;
  days?: number;
  everyHours?: number;
}): DemoSample[] => {
  const days = opts.days ?? 60;
  const step = (opts.everyHours ?? 6) * 3_600_000;
  const out: DemoSample[] = [];
  const count = Math.floor((days * 86_400_000) / step);
  for (const s of SERIES) {
    for (let i = count; i >= 0; i--) {
      const ageMs = i * step;
      const ageDays = ageMs / 86_400_000;
      const ripple = Math.sin(i * 1.7) * 0.2 * GB;
      const used = Math.max(0, Math.round(s.nowBytes - s.perDay * ageDays + ripple));
      out.push({
        subject: s.subject,
        usedBytes: Math.min(used, s.totalBytes),
        totalBytes: s.totalBytes,
        at: new Date(opts.now.getTime() - ageMs),
      });
    }
  }
  return out;
};
