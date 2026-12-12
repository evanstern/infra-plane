import { describe, expect, it } from "vitest";
import {
  consoleSessionSchema,
  ERROR_CODES,
  hintSchema,
  METRIC_TIMEFRAMES,
  metricSeriesSchema,
  PLAN_ACTIONS,
  planActionSchema,
  planChangeRequestSchema,
  transcodeSchema,
  vmDiskGrowParamsSchema,
  vmResourcesSchema,
} from "../src/index.js";

const resources = {
  vmid: 9001,
  cores: 4,
  sockets: 1,
  memoryMiB: 8192,
  balloonMiB: null,
  disks: [{ id: "scsi0", sizeGiB: 32, storage: "local-example", bus: "scsi" }],
  devices: [{ id: "hostpci0", kind: "gpu", name: "0000:01:00" }],
  readAt: "2026-12-12T10:00:00.000Z",
};

describe("vm resources wire schemas", () => {
  it("accepts resources, a series, a hint, a session and a transcode", () => {
    expect(vmResourcesSchema.parse(resources)).toEqual(resources);
    const series = {
      vmid: 9001,
      timeframe: "week",
      points: [
        {
          at: "2026-12-12T09:00:00.000Z",
          cpuPct: 5,
          memPct: 40,
          diskReadBps: 0,
          diskWriteBps: 10,
          netInBps: 1,
          netOutBps: 2,
        },
      ],
      readAt: "2026-12-12T10:00:00.000Z",
    };
    expect(metricSeriesSchema.parse(series)).toEqual(series);
    const hint = {
      kind: "cpu-over",
      severity: "info",
      sentence: "CPU p95 was 6% of 8 cores over 7 days: 2 cores would do.",
      evidence: "p95 6%",
      proposal: { cores: 2 },
    };
    expect(hintSchema.parse(hint)).toEqual(hint);
    const session = {
      id: "c1",
      vmid: 9001,
      operator: "op",
      opened: "2026-12-12T10:00:00.000Z",
      closed: null,
      reason: null,
    };
    expect(consoleSessionSchema.parse(session)).toEqual(session);
    const t = { server: "media", client: "tv", item: null, codec: "h264", hardware: false };
    expect(transcodeSchema.parse(t)).toEqual(t);
  });

  it("limits timeframes and rejects unknown hint kinds", () => {
    expect(METRIC_TIMEFRAMES).toEqual(["hour", "day", "week"]);
    expect(hintSchema.safeParse({ kind: "other" }).success).toBe(false);
  });

  it("bounds the disk grow params", () => {
    expect(vmDiskGrowParamsSchema.safeParse({ disk: "scsi0", newSizeGiB: 48 }).success).toBe(true);
    expect(vmDiskGrowParamsSchema.safeParse({ disk: "", newSizeGiB: 48 }).success).toBe(false);
    expect(vmDiskGrowParamsSchema.safeParse({ disk: "scsi0", newSizeGiB: 0 }).success).toBe(false);
    expect(vmDiskGrowParamsSchema.safeParse({ disk: "scsi0", newSizeGiB: 1.5 }).success).toBe(
      false,
    );
  });

  it("registers the plan action and the four codes", () => {
    expect(PLAN_ACTIONS).toContain("vm.disk.grow");
    expect(planActionSchema.safeParse("vm.disk.grow").success).toBe(true);
    expect(
      planChangeRequestSchema.safeParse({
        action: "vm.disk.grow",
        vmid: 9001,
        params: { disk: "scsi0", newSizeGiB: 48 },
      }).success,
    ).toBe(true);
    expect(planChangeRequestSchema.safeParse({ action: "vm.disk.grow" }).success).toBe(false);
    for (const code of [
      "vm.disk_shrink",
      "vm.disk_ceiling",
      "console.unavailable",
      "console.busy",
    ] as const) {
      expect(ERROR_CODES[code].message.length).toBeGreaterThan(0);
    }
    expect(ERROR_CODES["vm.disk_shrink"].status).toBe(422);
    expect(ERROR_CODES["vm.disk_ceiling"].status).toBe(422);
    expect(ERROR_CODES["console.unavailable"].status).toBe(409);
    expect(ERROR_CODES["console.busy"].status).toBe(409);
  });
});
