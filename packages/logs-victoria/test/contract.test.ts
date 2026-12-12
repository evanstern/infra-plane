import { logQueryContract } from "@infra-plane/core/test/contract";
import { createVictoriaLogsSource } from "../src/index.js";
import {
  FIXTURE_TOKEN,
  seedLines,
  startVictoriaFixture,
} from "./fixtures/victoria-fixture-server.js";
import { closedPort } from "./ports.js";

logQueryContract("logs-victoria over the LogsQL fixture", async () => {
  const to = new Date();
  const fx = await startVictoriaFixture({ token: FIXTURE_TOKEN, lines: seedLines(to.getTime()) });
  const make = (url: string, token?: string) =>
    createVictoriaLogsSource({
      name: "logs-example",
      baseUrl: url,
      retentionDays: 30,
      ...(token ? { token } : {}),
    });
  const dead = await closedPort();
  return {
    source: make(fx.url, FIXTURE_TOKEN),
    fixtures: {
      from: new Date(to.getTime() - 3 * 3600_000),
      to: new Date(to.getTime() + 1000),
      selector: { label: "container_name", value: "shop-web-1" },
      selectorLines: 6,
      otherSelector: { label: "container_name", value: "shop-cache-1" },
      sharedSelector: { label: "host", value: "docker-example-01" },
      term: "error",
      termLines: 2,
      level: "error",
      nativeOk: 'container_name:="shop-web-1"',
      nativeBad: "container_name:=",
    },
    unreachable: () => make(`http://127.0.0.1:${dead}`),
    forbidden: () => make(fx.url, "wrong-token"),
    cleanup: () => fx.close(),
  };
});
