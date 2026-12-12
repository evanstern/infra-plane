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
