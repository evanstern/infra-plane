import { checkSourceContract } from "@infra-plane/core/test/contract";
import { createGatusCheckSource } from "../src/index.js";
import { FIXTURE_TOKEN, startGatusFixture } from "./fixtures/gatus-fixture-server.js";
import { closedPort } from "./ports.js";

checkSourceContract("health-gatus over the status API fixture", async () => {
  const fx = await startGatusFixture({ token: FIXTURE_TOKEN });
  const make = (url: string, token?: string) =>
    createGatusCheckSource({
      name: "gatus-example",
      baseUrl: url,
      ...(token ? { token } : {}),
      pageSize: 2,
    });
  const dead = await closedPort();
  return {
    source: make(fx.url, FIXTURE_TOKEN),
    fixtures: {
      passing: {
        id: "docker-example-01_shop",
        name: "shop",
        group: "docker-example-01",
        kind: "http",
        intervalSec: 60,
      },
      failing: {
        id: "docker-example-01_cache",
        name: "cache",
        group: "docker-example-01",
        kind: "tcp",
        intervalSec: 60,
        conditionText: "[CONNECTED]",
      },
      long: {
        id: "docker-example-02_daily",
        name: "daily",
        group: "docker-example-02",
        kind: "http",
        intervalSec: 86_400,
      },
    },
    unreachable: () => make(`http://127.0.0.1:${dead}`),
    forbidden: () => make(fx.url, "wrong-token"),
    cleanup: () => fx.close(),
  };
});
