// Each read port's contract suite, run against the adapter talking to the example plugin on a
// loopback port (spec 126 D7): a plugin that passes behaves like an in-tree adapter.
import {
  checkSourceContract,
  expiryContract,
  logQueryContract,
  metricsSourceContract,
} from "@infra-plane/core/test/contract";
import { startExamplePlugin } from "@infra-plane/plugin-example";
import {
  createPluginCheckSource,
  createPluginClient,
  createPluginExpirySource,
  createPluginLogQuery,
  createPluginMetricsSource,
} from "../src/index.js";
import { closedPort } from "./ports.js";

const TOKEN = "contract-only-token";

const setup = async () => {
  const plugin = await startExamplePlugin(0, { token: TOKEN });
  const dead = await closedPort();
  const client = (url: string, token?: string) =>
    createPluginClient({ plugin: "example", url, ...(token ? { token } : {}) });
  return {
    good: client(plugin.url, TOKEN),
    wrongToken: () => client(plugin.url, "wrong-token"),
    dead: () => client(`http://127.0.0.1:${dead}/mcp`),
    cleanup: () => plugin.close(),
  };
};

checkSourceContract("adapter-plugin-mcp over the example plugin", async () => {
  const s = await setup();
  const source = createPluginCheckSource({ name: "checks-example", client: s.good });
  await source.ready();
  return {
    source,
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
    unreachable: () => createPluginCheckSource({ name: "dead", client: s.dead() }),
    forbidden: () => createPluginCheckSource({ name: "refused", client: s.wrongToken() }),
    cleanup: s.cleanup,
  };
});

logQueryContract("adapter-plugin-mcp over the example plugin", async () => {
  const s = await setup();
  const source = createPluginLogQuery({ name: "logs-example", client: s.good });
  await source.ready();
  return {
    source,
    fixtures: {
      from: new Date("2026-01-01T09:00:00Z"),
      to: new Date("2026-01-01T13:00:00Z"),
      selector: { label: "service", value: "shop" },
      selectorLines: 6,
      otherSelector: { label: "service", value: "cache" },
      sharedSelector: { label: "env", value: "example" },
      term: "cache",
      termLines: 1,
      level: "info",
      nativeOk: "service=shop",
      nativeBad: "service shop",
    },
    unreachable: () => createPluginLogQuery({ name: "dead", client: s.dead() }),
    forbidden: () => createPluginLogQuery({ name: "refused", client: s.wrongToken() }),
    cleanup: s.cleanup,
  };
});

metricsSourceContract("adapter-plugin-mcp over the example plugin", async () => {
  const s = await setup();
  const source = createPluginMetricsSource({ name: "metrics-example", client: s.good });
  await source.ready();
  return {
    source,
    fixtures: {
      up: { id: "host-a", name: "node-a" },
      notUp: { id: "host-b", name: "node-b", status: "down" },
      container: { host: "node-a", name: "shop" },
    },
    unreachable: () => createPluginMetricsSource({ name: "dead", client: s.dead() }),
    forbidden: () => createPluginMetricsSource({ name: "refused", client: s.wrongToken() }),
    cleanup: s.cleanup,
  };
});

expiryContract("adapter-plugin-mcp over the example plugin", async () => {
  const s = await setup();
  const port = createPluginExpirySource({ name: "expiry-example", client: s.good });
  await port.ready();
  return {
    port,
    fixtures: {
      item: {
        id: "tls:shop.example.internal:443",
        kind: "certificate",
        subject: "shop.example.internal:443",
      },
      tunnel: { id: "tunnel:node-a", subject: "node-a", online: true },
    },
    unreachable: () => createPluginExpirySource({ name: "dead", client: s.dead() }),
    forbidden: () => createPluginExpirySource({ name: "refused", client: s.wrongToken() }),
    cleanup: s.cleanup,
  };
});
