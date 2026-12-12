import { afterEach, describe, expect, it } from "vitest";
import { createFakeMountProbe, type MountControl, startMountControl } from "../src/index.js";

let control: MountControl | undefined;
afterEach(async () => {
  await control?.close();
  control = undefined;
});

const call = (c: MountControl, path: string, method = "POST", body?: object) =>
  fetch(`http://127.0.0.1:${c.port}${path}`, {
    method,
    ...(body
      ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } }
      : {}),
  });

const HOST = "app-01.example.internal";

describe("mount control endpoint", () => {
  it("makes a mount stale, sets the remount outcome and toggles a host", async () => {
    const p = createFakeMountProbe({
      name: "probe-example",
      hosts: { [HOST]: [{ mountPoint: "/mnt/media", source: null, state: "ok" }] },
    });
    control = await startMountControl([p], 0);
    const far = () => new Date(Date.now() + 5000);
    const req = [{ mountPoint: "/mnt/media", mode: "rw" as const }];

    expect(
      (
        await call(
          control,
          `/mounts/probe-example/hosts/${HOST}/mounts/${encodeURIComponent("/mnt/media")}/state`,
          "POST",
          { state: "stale" },
        )
      ).status,
    ).toBe(204);
    expect((await p.probe(HOST, req, far()))[0]?.state).toBe("stale");

    expect(
      (await call(control, "/mounts/probe-example/remount", "POST", { outcome: "fails" })).status,
    ).toBe(204);
    await expect(p.remount(HOST, "/mnt/media", far())).rejects.toBeDefined();

    expect((await call(control, `/mounts/probe-example/hosts/${HOST}/unreachable`)).status).toBe(
      204,
    );
    expect((await p.probe(HOST, req, far()))[0]?.state).toBe("unreachable");
    expect(
      (await call(control, `/mounts/probe-example/hosts/${HOST}/unreachable`, "DELETE")).status,
    ).toBe(204);
  });

  it("answers 404 for an unknown probe, host or route, and for a bad state", async () => {
    const p = createFakeMountProbe({
      name: "probe-example",
      hosts: { [HOST]: [{ mountPoint: "/mnt/media", source: null, state: "ok" }] },
    });
    control = await startMountControl([p], 0);
    expect((await call(control, `/mounts/other/hosts/${HOST}/unreachable`)).status).toBe(404);
    expect((await call(control, "/mounts/probe-example/hosts/zz/unreachable")).status).toBe(404);
    expect((await call(control, "/nope")).status).toBe(404);
    expect(
      (
        await call(
          control,
          `/mounts/probe-example/hosts/${HOST}/mounts/${encodeURIComponent("/mnt/media")}/state`,
          "POST",
          { state: "weird" },
        )
      ).status,
    ).toBe(404);
  });
});
