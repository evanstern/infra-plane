import { describe, expect, it } from "vitest";
import {
  CAPACITY_STATES,
  CHECK_KINDS,
  ENTITY_KEY_RE,
  ERROR_CODES,
  entityKeySchema,
  forecastSchema,
  mountFingerprintSchema,
  mountPlanTargetSchema,
  mountProbeConfigSchema,
  mountProbeStatusSchema,
  PLAN_ACTIONS,
  planChangeRequestSchema,
  planFingerprintSchema,
  planTargetSchema,
  shareDetailSchema,
  shareViewSchema,
  storageConfigFileSchema,
  storageInstanceViewSchema,
  storageReportSchema,
  TIMELINE_KINDS,
} from "../src/index.js";

const share = {
  key: "share:nas-a/media",
  instance: "nas-a",
  name: "media",
  volume: { id: "volume_1", name: "Volume 1", status: "normal" },
  protocols: ["nfs"],
  usedBytes: 100,
  quotaBytes: null,
  capacity: "ok",
  fillDate: null,
  mounts: [
    {
      host: "app-01.example.internal",
      vm: 101,
      mountPoint: "/mnt/media",
      mode: "ro",
      state: "ok",
      latencyMs: 4,
      at: "2026-12-12T10:00:00.000Z",
    },
  ],
  at: "2026-12-12T10:00:00.000Z",
};

const forecast = {
  subject: "share:nas-a/media",
  method: "linear",
  windowDays: 30,
  horizonDays: 90,
  samples: 720,
  spanDays: 30,
  slopeBytesPerDay: 1024,
  fillDate: "2027-02-01T00:00:00.000Z",
  usedPct: 50,
  state: "filling",
};

describe("share entity key", () => {
  it("accepts share:<instance>/<share> and nothing shorter", () => {
    for (const ok of ["share:nas-a/media", "share:nas-a/media/sub", "share:a/b"]) {
      expect(ENTITY_KEY_RE.test(ok)).toBe(true);
      expect(entityKeySchema.safeParse(ok).success).toBe(true);
    }
    for (const bad of ["share:", "share:nas-a", "share:nas-a/", "share:/media", "share:media"]) {
      expect(ENTITY_KEY_RE.test(bad)).toBe(false);
    }
  });

  it("keeps the existing keys valid", () => {
    for (const ok of ["vm:101", "node:n", "service:db", "stack:h/s", "workload:h/w"]) {
      expect(entityKeySchema.safeParse(ok).success).toBe(true);
    }
  });
});

describe("storage vocabulary", () => {
  it("adds the share and volume check kinds and the storage.remount timeline kind", () => {
    expect(CHECK_KINDS).toContain("share");
    expect(CHECK_KINDS).toContain("volume");
    expect(TIMELINE_KINDS).toContain("storage.remount");
  });

  it("declares the Capacity states", () => {
    expect([...CAPACITY_STATES]).toEqual(["ok", "filling", "full", "unknown"]);
  });

  it("registers the four storage codes", () => {
    expect(ERROR_CODES["storage.bad_share"].status).toBe(400);
    expect(ERROR_CODES["storage.unknown_share"].status).toBe(404);
    expect(ERROR_CODES["storage.unknown_instance"].status).toBe(404);
    expect(ERROR_CODES["storage.no_remount"].status).toBe(409);
  });
});

describe("storage wire schemas", () => {
  it("accepts an instance view, a share, a forecast, a detail and a report", () => {
    const inst = {
      name: "nas-a",
      kind: "synology",
      capabilities: { volumes: true, shares: true, quotas: true },
      reachable: true,
      lastReadAt: "2026-12-12T10:00:00.000Z",
      error: null,
      lastScanAt: "2026-12-12T10:00:00.000Z",
      nextScanAt: "2026-12-12T10:01:00.000Z",
      scanning: false,
      accessMode: "fileStation",
      account: "infra-plane-ro",
      shareCount: 3,
      hiddenCount: 1,
    };
    expect(storageInstanceViewSchema.parse(inst)).toEqual(inst);
    expect(shareViewSchema.parse(share)).toEqual(share);
    expect(forecastSchema.parse(forecast)).toEqual(forecast);
    const detail = { share, forecast: { ...forecast, points: [] } };
    expect(shareDetailSchema.safeParse(detail).success).toBe(true);
    const report = {
      subjects: [
        { type: "share", ...share },
        {
          type: "volume",
          key: "volume:nas-a/volume_1",
          instance: "nas-a",
          name: "Volume 1",
          status: "normal",
          usedBytes: 1,
          totalBytes: 2,
          capacity: "ok",
          fillDate: null,
          at: "2026-12-12T10:00:00.000Z",
        },
        {
          type: "vm-disk",
          key: "vm:101/disk",
          vm: 101,
          name: "app-01",
          usedBytes: 1,
          totalBytes: 2,
          capacity: "unknown",
          fillDate: null,
          at: "2026-12-12T10:00:00.000Z",
        },
      ],
      instances: [inst],
      readAt: "2026-12-12T10:00:00.000Z",
    };
    expect(storageReportSchema.parse(report)).toEqual(report);
  });

  it("rejects an unknown capacity state", () => {
    expect(shareViewSchema.safeParse({ ...share, capacity: "nearly" }).success).toBe(false);
  });
});

describe("deployment file", () => {
  const file = {
    sampling: { every: "1h", keepDays: 400 },
    forecast: { windowDays: 30, horizonDays: 90, minDays: 7, fullPct: 95 },
    instances: [
      {
        name: "nas-a",
        kind: "synology",
        url: "https://nas.example.internal:5001",
        userEnv: "IP_NAS_A_USER",
        passwordEnv: "IP_NAS_A_PASSWORD",
        caFile: "/run/secrets/nas-ca.pem",
      },
    ],
    probes: [
      {
        name: "ssh",
        kind: "ssh",
        user: "infra-plane",
        keyFileEnv: "IP_MOUNT_SSH_KEY_FILE",
        knownHostsFile: "/run/secrets/known_hosts",
        every: "60s",
        timeout: "5s",
      },
    ],
    mounts: [
      {
        host: "app-01.example.internal",
        vm: 101,
        mountPoint: "/mnt/media",
        share: "nas-a/media",
        mode: "ro",
        probe: "ssh",
      },
    ],
  };

  it("accepts the documented file", () => {
    expect(storageConfigFileSchema.safeParse(file).success).toBe(true);
  });

  it("applies the defaults when the optional blocks are omitted", () => {
    const parsed = storageConfigFileSchema.parse({ instances: file.instances });
    expect(parsed.sampling).toEqual({ every: "1h", keepDays: 400 });
    expect(parsed.forecast).toEqual({ windowDays: 30, horizonDays: 90, minDays: 7, fullPct: 95 });
    expect(parsed.probes).toEqual([]);
    expect(parsed.mounts).toEqual([]);
  });

  it("refuses an instance name with a slash, an unsafe mount point and a bad share", () => {
    const inst = file.instances[0];
    expect(
      storageConfigFileSchema.safeParse({ instances: [{ ...inst, name: "nas/a" }] }).success,
    ).toBe(false);
    expect(
      storageConfigFileSchema.safeParse({
        ...file,
        mounts: [{ ...file.mounts[0], mountPoint: "/mnt/a b; rm" }],
      }).success,
    ).toBe(false);
    expect(
      storageConfigFileSchema.safeParse({
        ...file,
        mounts: [{ ...file.mounts[0], share: "media" }],
      }).success,
    ).toBe(false);
  });

  it("refuses a mount point with a .. segment", () => {
    expect(
      storageConfigFileSchema.safeParse({
        ...file,
        mounts: [{ ...file.mounts[0], mountPoint: "/mnt/../etc" }],
      }).success,
    ).toBe(false);
  });

  it("names a credential by environment variable, never by value", () => {
    expect(mountProbeConfigSchema.safeParse(file.probes[0]).success).toBe(true);
    expect(
      mountProbeConfigSchema.safeParse({ ...file.probes[0], keyFileEnv: undefined }).success,
    ).toBe(false);
  });
});

describe("storage.remount on the plan wire", () => {
  const params = {
    host: "app-01.example.internal",
    mountPoint: "/mnt/media",
    share: "nas-a/media",
  };

  it("is a plan action, with a mount target and fingerprint among the variants", () => {
    expect(PLAN_ACTIONS).toContain("storage.remount");
    const target = {
      kind: "mount",
      host: params.host,
      mountPoint: params.mountPoint,
      share: params.share,
      name: `${params.host}:${params.mountPoint}`,
      vmid: null,
    };
    expect(mountPlanTargetSchema.safeParse(target).success).toBe(true);
    expect(planTargetSchema.safeParse(target).success).toBe(true);
    const fingerprint = {
      host: params.host,
      mountPoint: params.mountPoint,
      share: params.share,
      source: null,
      state: "stale",
      targetCounter: 0,
    };
    expect(mountFingerprintSchema.safeParse(fingerprint).success).toBe(true);
    expect(planFingerprintSchema.safeParse(fingerprint).success).toBe(true);
  });

  it("takes its mount in params, never at the top level", () => {
    expect(planChangeRequestSchema.safeParse({ action: "storage.remount", params }).success).toBe(
      true,
    );
    expect(planChangeRequestSchema.safeParse({ action: "storage.remount" }).success).toBe(false);
    expect(
      planChangeRequestSchema.safeParse({
        action: "storage.remount",
        params: { ...params, mountPoint: "/mnt/../etc" },
      }).success,
    ).toBe(false);
    for (const extra of [{ vmid: 101 }, { host: "h" }, { workloadId: "w" }]) {
      expect(
        planChangeRequestSchema.safeParse({ action: "storage.remount", params, ...extra }).success,
      ).toBe(false);
    }
    // The other families still refuse a mount action's shape.
    expect(planChangeRequestSchema.safeParse({ action: "vm.start", vmid: 101 }).success).toBe(true);
  });
});

describe("mountProbeStatusSchema", () => {
  it("accepts a probe status and refuses a negative mount count", () => {
    const ok = {
      name: "ssh",
      kind: "ssh",
      remount: true,
      mounts: 3,
      reachable: true,
      lastReadAt: "2026-12-01T00:00:00.000Z",
      error: null,
    };
    expect(mountProbeStatusSchema.safeParse(ok).success).toBe(true);
    expect(mountProbeStatusSchema.safeParse({ ...ok, mounts: -1 }).success).toBe(false);
  });
});
