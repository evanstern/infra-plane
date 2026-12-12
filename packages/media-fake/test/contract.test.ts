import { mediaServerContract } from "@infra-plane/core/test/contract";
import { createFakeMediaServer } from "../src/index.js";

mediaServerContract("media-fake", async () => ({
  server: createFakeMediaServer({ name: "media-example" }),
  fixtures: { transcodes: { count: 2, software: 1 } },
  idle: () => createFakeMediaServer({ name: "media-idle", transcodes: [] }),
  unreachable: () => {
    const down = createFakeMediaServer({ name: "media-down" });
    down.setUnreachable(true);
    return down;
  },
  cleanup: async () => {},
}));
