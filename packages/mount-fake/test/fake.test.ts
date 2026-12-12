import { PortError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeMountProbe } from "../src/index.js";

const far = () => new Date(Date.now() + 5000);
const HOST = "app-01.example.internal";
const seed = () =>
  createFakeMountProbe({
    name: "probe-example",
    hosts: { [HOST]: [{ mountPoint: "/mnt/media", source: null, state: "ok", latencyMs: 4 }] },
  });

describe("fake mount probe control methods", () => {
  it("makes a mount stale and back", async () => {
    const p = seed();
    p.setState(HOST, "/mnt/media", "stale");
    expect((await p.probe(HOST, [{ mountPoint: "/mnt/media", mode: "rw" }], far()))[0]?.state).toBe(
      "stale",
    );
    p.setState(HOST, "/mnt/media", "ok");
    expect((await p.probe(HOST, [{ mountPoint: "/mnt/media", mode: "rw" }], far()))[0]?.state).toBe(
      "ok",
    );
  });

  it("answers an unknown host as unreachable for every mount", async () => {
    const p = seed();
    const out = await p.probe(
      "nowhere.example.internal",
      [{ mountPoint: "/mnt/x", mode: "rw" }],
      far(),
    );
    expect(out.map((r) => r.state)).toEqual(["unreachable"]);
  });

  it("remount heals by default, and can be set to fail or to do nothing", async () => {
    const p = seed();
    p.setState(HOST, "/mnt/media", "stale");
    await p.remount(HOST, "/mnt/media", far());
    expect((await p.probe(HOST, [{ mountPoint: "/mnt/media", mode: "rw" }], far()))[0]?.state).toBe(
      "ok",
    );

    p.setState(HOST, "/mnt/media", "stale");
    p.setRemountOutcome("fails");
    await expect(p.remount(HOST, "/mnt/media", far())).rejects.toBeInstanceOf(PortError);
    expect((await p.probe(HOST, [{ mountPoint: "/mnt/media", mode: "rw" }], far()))[0]?.state).toBe(
      "stale",
    );

    p.setRemountOutcome("no-effect");
    await p.remount(HOST, "/mnt/media", far());
    expect((await p.probe(HOST, [{ mountPoint: "/mnt/media", mode: "rw" }], far()))[0]?.state).toBe(
      "stale",
    );
  });

  it("records each remount it was asked for", async () => {
    const p = seed();
    await p.remount(HOST, "/mnt/media", far());
    expect(p.remounts).toEqual([{ host: HOST, mountPoint: "/mnt/media" }]);
  });

  it("refuses to remount a mount that is not declared on the host", async () => {
    const p = seed();
    await expect(p.remount(HOST, "/mnt/other", far())).rejects.toMatchObject({ code: "Invalid" });
  });
});
