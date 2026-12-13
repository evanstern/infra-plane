import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeStorage } from "../src/index.js";

const far = () => new Date(Date.now() + 5000);
const seed = () =>
  createFakeStorage({
    instance: "nas-example",
    volumes: [{ id: "v1", name: "Volume 1", totalBytes: 100, usedBytes: 40 }],
    shares: [{ name: "media", volumeId: "v1", usedBytes: 10, quotaBytes: 20 }],
  });

describe("fake storage control methods", () => {
  it("changes volume status and use, and share use and quota", async () => {
    const s = seed();
    s.setVolumeStatus("v1", "crashed");
    s.setVolumeUse("v1", 90);
    s.setShareUse("media", 15);
    s.setShareQuota("media", null);
    const v = (await s.listVolumes(far()))[0];
    expect([v?.status, v?.usedBytes]).toEqual(["crashed", 90]);
    const sh = (await s.listShares(far()))[0];
    expect([sh?.usedBytes, sh?.quotaBytes]).toEqual([15, null]);
  });

  it("refuses a control call for an id it does not hold", () => {
    const s = seed();
    expect(() => s.setVolumeStatus("nope", "normal")).toThrow(PortError);
    expect(() => s.setShareUse("nope", 1)).toThrow(PortError);
  });

  it("stamps reads with the injected clock", async () => {
    const at = new Date("2026-12-12T10:00:00.000Z");
    const s = createFakeStorage({
      instance: "nas-example",
      volumes: [],
      shares: [],
      clock: () => at,
    });
    expect(await s.listVolumes(new Date(at.getTime() + 1000))).toEqual([]);
    await expect(s.listShares(at)).rejects.toMatchObject({ code: "Unreachable" });
  });

  it("refuses an instance name with a slash", () => {
    expect(() => createFakeStorage({ instance: "a/b", volumes: [], shares: [] })).toThrow(
      PortError,
    );
  });
});

describe("fake storage history (spec 108 R6)", () => {
  it("serves a deterministic series ending at the injected clock", async () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const make = () =>
      createFakeStorage({
        instance: "nas-example",
        clock: () => now,
        volumes: [{ id: "v1", name: "V1", totalBytes: 1000, usedBytes: 600 }],
        shares: [],
      });
    const a = await make().volumeHistory?.("v1", 30, new Date(now.getTime() + 5000));
    const b = await make().volumeHistory?.("v1", 30, new Date(now.getTime() + 5000));
    expect(a).toEqual(b);
    expect(a?.length).toBeGreaterThan(24);
    expect(a?.at(-1)?.at).toEqual(now);
    expect(a?.at(-1)?.usedBytes).toBe(600);
    expect((a?.[0]?.usedBytes ?? 0) < 600).toBe(true);
  });
});
