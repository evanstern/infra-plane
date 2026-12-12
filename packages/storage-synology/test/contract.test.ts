import { storageContract } from "@infra-plane/core/test/contract";
import { createSynologyStorage } from "../src/index.js";
import { FIXTURE_PASSWORD, FIXTURE_USER, startDsmFixture } from "./fixtures/dsm-fixture-server.js";
import { closedPort } from "./ports.js";

storageContract("storage-synology over the DSM web API fixture", async () => {
  const fx = await startDsmFixture();
  const make = (url: string, password = FIXTURE_PASSWORD) =>
    createSynologyStorage({
      instance: "nas-example",
      baseUrl: url,
      username: FIXTURE_USER,
      password,
    });
  const dead = await closedPort();
  return {
    port: make(fx.url),
    fixtures: {
      volume: { id: "volume_1", name: "Volume 1", status: "normal" },
      degradedVolume: { id: "volume_2", name: "Volume 2", status: "degraded" },
      share: { name: "media", volumeId: "volume_1", quotaBytes: 30_000 * 1_048_576 },
    },
    unreachable: () => make(`http://127.0.0.1:${dead}`),
    forbidden: () => make(fx.url, "wrong-password"),
    cleanup: () => fx.close(),
  };
});
