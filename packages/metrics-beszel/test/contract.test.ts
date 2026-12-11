import { metricsSourceContract } from "@infra-plane/core/test/contract";
import { createBeszelMetricsSource } from "../src/index.js";
import {
  FIXTURE_IDENTITY,
  FIXTURE_PASSWORD,
  startBeszelFixture,
} from "./fixtures/beszel-fixture-server.js";
import { closedPort } from "./ports.js";

metricsSourceContract("metrics-beszel over the PocketBase fixture", async () => {
  const fx = await startBeszelFixture();
  const make = (url: string, password = FIXTURE_PASSWORD) =>
    createBeszelMetricsSource({
      name: "beszel-example",
      baseUrl: url,
      identity: FIXTURE_IDENTITY,
      password,
      pageSize: 2,
    });
  const dead = await closedPort();
  return {
    source: make(fx.url),
    fixtures: {
      up: { id: "sys000000000001", name: "docker-example-01" },
      notUp: { id: "sys000000000002", name: "docker-example-02", status: "down" },
      container: { host: "docker-example-01", name: "shop-web-1" },
    },
    unreachable: () => make(`http://127.0.0.1:${dead}`),
    forbidden: () => make(fx.url, "wrong-password"),
    cleanup: () => fx.close(),
  };
});
