import { mediaServerContract } from "@infra-plane/core/test/contract";
import { createEmbyMediaServer } from "../src/index.js";
import { FIXTURE_API_KEY, startEmbyFixture } from "./fixtures/emby-fixture-server.js";
import { closedPort } from "./ports.js";

mediaServerContract("media-emby over the sessions fixture", async () => {
  const fx = await startEmbyFixture();
  const idle = await startEmbyFixture({ sessions: [{ Id: "x", Client: "Example Remote" }] });
  const dead = await closedPort();
  const make = (url: string, apiKey: string) =>
    createEmbyMediaServer({ name: "emby-example", baseUrl: url, apiKey });
  return {
    server: make(fx.url, FIXTURE_API_KEY),
    fixtures: { transcodes: { count: 2, software: 1 } },
    idle: () => make(idle.url, FIXTURE_API_KEY),
    unreachable: () => make(`http://127.0.0.1:${dead}`, FIXTURE_API_KEY),
    forbidden: () => make(fx.url, "wrong-key"),
    cleanup: async () => {
      await fx.close();
      await idle.close();
    },
  };
});
