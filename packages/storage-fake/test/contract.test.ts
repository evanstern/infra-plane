import { storageContract } from "@infra-plane/core/test/contract";
import { createFakeStorage } from "../src/index.js";

const GB = 1_000_000_000;

const build = () =>
  createFakeStorage({
    instance: "nas-example",
    volumes: [
      { id: "volume_1", name: "Volume 1", totalBytes: 100 * GB, usedBytes: 40 * GB },
      {
        id: "volume_2",
        name: "Volume 2",
        status: "degraded",
        totalBytes: 50 * GB,
        usedBytes: 10 * GB,
      },
    ],
    shares: [
      {
        name: "media",
        volumeId: "volume_1",
        protocols: ["nfs", "smb"],
        usedBytes: 20 * GB,
        quotaBytes: 30 * GB,
      },
      { name: "scratch", volumeId: "volume_2", protocols: ["nfs"], usedBytes: 1 * GB },
    ],
  });

storageContract("storage-fake", async () => ({
  port: build(),
  fixtures: {
    volume: { id: "volume_1", name: "Volume 1", status: "normal" },
    degradedVolume: { id: "volume_2", name: "Volume 2", status: "degraded" },
    share: {
      name: "media",
      volumeId: "volume_1",
      protocols: ["nfs", "smb"],
      quotaBytes: 30 * GB,
    },
  },
  unreachable: () => {
    const p = build();
    p.setUnreachable(true);
    return p;
  },
  forbidden: () => {
    const p = build();
    p.setForbidden(true);
    return p;
  },
  async cleanup() {},
}));

storageContract("storage-fake without optional capabilities", async () => {
  const port = build();
  port.dropCapability("quotas");
  return {
    port,
    fixtures: {
      volume: { id: "volume_1", name: "Volume 1", status: "normal" },
      share: { name: "media", volumeId: "volume_1", quotaBytes: null },
    },
    async cleanup() {},
  };
});

storageContract("storage-fake shares only", async () => {
  const port = build();
  port.dropCapability("volumes");
  return {
    port,
    fixtures: {
      volume: { id: "volume_1", name: "Volume 1", status: "normal" },
      share: { name: "media", volumeId: "volume_1" },
    },
    async cleanup() {},
  };
});

storageContract("storage-fake without history", async () => {
  const port = createFakeStorage({
    instance: "nas-example",
    history: false,
    volumes: [{ id: "volume_1", name: "Volume 1", totalBytes: 100 * GB, usedBytes: 40 * GB }],
    shares: [],
  });
  port.dropCapability("shares");
  return {
    port,
    fixtures: {
      volume: { id: "volume_1", name: "Volume 1", status: "normal" },
      share: { name: "media", volumeId: "volume_1" },
    },
    async cleanup() {},
  };
});
