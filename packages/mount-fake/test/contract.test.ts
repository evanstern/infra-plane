import { mountProbeContract } from "@infra-plane/core/test/contract";
import { createFakeMountProbe } from "../src/index.js";

const HOST = "app-01.example.internal";

const build = (canRemount = true) =>
  createFakeMountProbe({
    name: "probe-example",
    canRemount,
    hosts: {
      [HOST]: [
        { mountPoint: "/mnt/media", source: "nas.example.internal:/volume1/media", state: "ok" },
        { mountPoint: "/mnt/stale", source: "nas.example.internal:/volume1/stale", state: "stale" },
        {
          mountPoint: "/mnt/ro",
          source: "nas.example.internal:/volume1/ro",
          state: "ok",
          actualMode: "ro",
        },
      ],
      "down.example.internal": [],
    },
  });

mountProbeContract("mount-fake", async () => {
  const probe = build();
  probe.setHostUnreachable("down.example.internal", true);
  return {
    probe,
    remountHeals: true,
    fixtures: {
      host: HOST,
      ok: { mountPoint: "/mnt/media", mode: "rw" },
      stale: { mountPoint: "/mnt/stale", mode: "rw" },
      missing: { mountPoint: "/mnt/absent", mode: "rw" },
      readOnly: { mountPoint: "/mnt/ro" },
      unreachableHost: "down.example.internal",
    },
    async cleanup() {},
  };
});

mountProbeContract("mount-fake without remount", async () => ({
  probe: build(false),
  fixtures: { host: HOST, ok: { mountPoint: "/mnt/media", mode: "rw" } },
  async cleanup() {},
}));
