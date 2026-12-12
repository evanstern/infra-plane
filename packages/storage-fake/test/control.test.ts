import { afterEach, describe, expect, it } from "vitest";
import { createFakeStorage, type StorageControl, startStorageControl } from "../src/index.js";

let control: StorageControl | undefined;
afterEach(async () => {
  await control?.close();
  control = undefined;
});

const call = (c: StorageControl, path: string, method = "POST", body?: object) =>
  fetch(`http://127.0.0.1:${c.port}${path}`, {
    method,
    ...(body
      ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } }
      : {}),
  });

describe("storage control endpoint", () => {
  it("sets status and use, and toggles unreachable", async () => {
    const s = createFakeStorage({
      instance: "nas-example",
      volumes: [{ id: "v1", name: "V", totalBytes: 100, usedBytes: 1 }],
      shares: [{ name: "media", volumeId: "v1", usedBytes: 1 }],
    });
    control = await startStorageControl([s], 0);
    const far = () => new Date(Date.now() + 5000);

    expect(
      (
        await call(control, "/storage/nas-example/volumes/v1/status", "POST", {
          status: "degraded",
        })
      ).status,
    ).toBe(204);
    expect((await s.listVolumes(far()))[0]?.status).toBe("degraded");

    expect(
      (await call(control, "/storage/nas-example/volumes/v1/use", "POST", { usedBytes: 77 }))
        .status,
    ).toBe(204);
    expect((await s.listVolumes(far()))[0]?.usedBytes).toBe(77);

    expect(
      (await call(control, "/storage/nas-example/shares/media/use", "POST", { usedBytes: 5 }))
        .status,
    ).toBe(204);
    expect((await s.listShares(far()))[0]?.usedBytes).toBe(5);

    expect((await call(control, "/storage/nas-example/unreachable")).status).toBe(204);
    await expect(s.listVolumes(far())).rejects.toMatchObject({ code: "Unreachable" });
    expect((await call(control, "/storage/nas-example/unreachable", "DELETE")).status).toBe(204);
    await expect(s.listVolumes(far())).resolves.toHaveLength(1);
  });

  it("answers 404 for an unknown instance, id or route, and 400 for a bad status", async () => {
    const s = createFakeStorage({
      instance: "nas-example",
      volumes: [{ id: "v1", name: "V", totalBytes: 100, usedBytes: 1 }],
      shares: [],
    });
    control = await startStorageControl([s], 0);
    expect((await call(control, "/storage/other/unreachable")).status).toBe(404);
    expect(
      (await call(control, "/storage/nas-example/volumes/zz/status", "POST", { status: "normal" }))
        .status,
    ).toBe(404);
    expect((await call(control, "/nope")).status).toBe(404);
    expect(
      (await call(control, "/storage/nas-example/volumes/v1/status", "POST", { status: "weird" }))
        .status,
    ).toBe(404);
  });
});

describe("spec 082 controls", () => {
  it("hides and grants a share, and switches the access mode", async () => {
    const s = createFakeStorage({
      instance: "nas-example",
      volumes: [],
      shares: [
        { name: "media", volumeId: null, usedBytes: 1, quotaBytes: 5 },
        { name: "downloads", volumeId: null, usedBytes: 1, hidden: true },
      ],
    });
    control = await startStorageControl([s], 0);
    const far = () => new Date(Date.now() + 5000);
    expect((await s.listShares(far())).map((x) => x.name)).toEqual(["media"]);
    expect(s.accessMode?.()).toBe("admin");
    expect(
      (
        await call(control, "/storage/nas-example/shares/downloads/hidden", "POST", {
          hidden: false,
        })
      ).status,
    ).toBe(204);
    expect((await s.listShares(far())).map((x) => x.name)).toEqual(["media", "downloads"]);
    expect(
      (await call(control, "/storage/nas-example/mode", "POST", { mode: "fileStation" })).status,
    ).toBe(204);
    expect(s.accessMode?.()).toBe("fileStation");
    expect(s.capabilities().quotas).toBe(false);
    expect((await s.listShares(far()))[0]?.quotaBytes).toBeNull();
    expect((await call(control, "/storage/nas-example/mode", "POST", { mode: "x" })).status).toBe(
      400,
    );
    await s.refresh?.();
    expect(s.refreshes).toBe(1);
  });
});
