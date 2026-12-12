import { mountProbeContract } from "@infra-plane/core/test/contract";
import { createSshMountProbe } from "../src/index.js";
import { createSim, nfs, type SimHost } from "./sim.js";

const HOST = "app-01.example.internal";

const build = () => {
  const hosts: Record<string, SimHost> = {
    [HOST]: {
      mounts: new Map([
        ["/mnt/media", nfs()],
        ["/mnt/stale", nfs({ statRc: 124 })],
        ["/mnt/ro", nfs({ options: "ro,relatime" })],
      ]),
    },
    "down.example.internal": { mounts: new Map(), down: true },
  };
  const sim = createSim(hosts);
  const probe = createSshMountProbe({
    name: "ssh-example",
    user: "infra-plane",
    keyFile: "/run/secrets/example-key",
    knownHostsFile: "/run/secrets/known_hosts",
    spawn: sim.spawn,
  });
  return { probe, sim };
};

mountProbeContract("mount-ssh over a simulated host", async () => ({
  probe: build().probe,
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
}));
