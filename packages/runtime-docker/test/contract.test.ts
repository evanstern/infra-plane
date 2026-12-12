import { runtimeContract } from "@infra-plane/core/test/contract";
import { createDockerRuntime } from "../src/index.js";
import {
  type EngineFixture,
  FIXTURE_TOKEN,
  IDS,
  startEngineFixture,
  WEB_LOG_TEXTS,
} from "./fixtures/engine-fixture-server.js";
import { closedPort } from "./fixtures/ports.js";

runtimeContract("runtime-docker over the Engine fixture", async () => {
  const fx: EngineFixture = await startEngineFixture({ token: FIXTURE_TOKEN });
  const runtime = createDockerRuntime({
    name: "docker-example-01",
    baseUrl: fx.url,
    token: FIXTURE_TOKEN,
    timeoutMs: 2000,
  });
  const dead = await closedPort();
  return {
    runtime,
    fixtures: {
      running: { id: IDS.web, stack: "shop" },
      ungrouped: { id: IDS.loose },
      unit: { id: IDS.web, unit: "web" },
      missingId: "no-such-container",
      logCap: { id: IDS.web, expected: { maxBytes: 10_000_000 } },
      logs: {
        id: IDS.web,
        texts: WEB_LOG_TEXTS,
        since: {
          at: new Date("2026-12-11T09:57:00.000Z"),
          texts: WEB_LOG_TEXTS.slice(2),
        },
      },
    },
    unreachable: () =>
      createDockerRuntime({
        name: "docker-example-01",
        baseUrl: `http://127.0.0.1:${dead}`,
        timeoutMs: 1000,
      }),
    emitLine: async (id, text) => fx.emitLine(id, text),
    cleanup: () => fx.close(),
  };
});
