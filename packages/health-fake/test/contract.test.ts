import { checkSourceContract, metricsSourceContract } from "@infra-plane/core/test/contract";
import { createFakeCheckSource, createFakeMetricsSource } from "../src/index.js";

const buildChecks = () =>
  createFakeCheckSource({
    name: "checks-example",
    checks: [
      {
        id: "web_shop",
        group: "docker-example-01",
        name: "shop",
        kind: "http",
        intervalSec: 60,
        pattern: "++++++++",
      },
      {
        id: "web_cache",
        group: "docker-example-01",
        name: "cache",
        kind: "tcp",
        intervalSec: 60,
        pattern: "--++++++",
        failedCondition: "[CONNECTED] == true",
      },
      { id: "daily", group: null, name: "daily", intervalSec: 86400, pattern: "+".repeat(80) },
    ],
  });

checkSourceContract("health-fake", async () => {
  const source = buildChecks();
  return {
    source,
    fixtures: {
      passing: {
        id: "web_shop",
        name: "shop",
        group: "docker-example-01",
        kind: "http",
        intervalSec: 60,
      },
      failing: {
        id: "web_cache",
        name: "cache",
        group: "docker-example-01",
        kind: "tcp",
        intervalSec: 60,
        conditionText: "[CONNECTED]",
      },
      long: { id: "daily", name: "daily", group: null, intervalSec: 86400 },
    },
    unreachable: () => {
      const dead = buildChecks();
      dead.setUnreachable(true);
      return dead;
    },
    forbidden: () => {
      const f = buildChecks();
      f.setForbidden(true);
      return f;
    },
    async cleanup() {},
  };
});

checkSourceContract("health-fake without optional capabilities", async () => {
  const source = buildChecks();
  source.dropCapability("interval");
  source.dropCapability("conditions");
  source.dropCapability("history");
  return {
    source,
    fixtures: { passing: { id: "web_shop", name: "shop", group: "docker-example-01" } },
    async cleanup() {},
  };
});

const buildMetrics = () =>
  createFakeMetricsSource({
    name: "metrics-example",
    hosts: [
      { id: "h1", name: "docker-example-01", cpuPct: 12, memPct: 41, diskPct: 55 },
      {
        id: "h2",
        name: "docker-example-02",
        status: "down",
        cpuPct: null,
        memPct: null,
        diskPct: null,
      },
    ],
    containers: [
      { host: "docker-example-01", name: "shop-web-1", cpuPct: 2.5, memBytes: 64_000_000 },
    ],
  });

metricsSourceContract("health-fake", async () => {
  const source = buildMetrics();
  return {
    source,
    fixtures: {
      up: { id: "h1", name: "docker-example-01" },
      notUp: { id: "h2", name: "docker-example-02", status: "down" },
      container: { host: "docker-example-01", name: "shop-web-1" },
    },
    unreachable: () => {
      const dead = buildMetrics();
      dead.setUnreachable(true);
      return dead;
    },
    forbidden: () => {
      const f = buildMetrics();
      f.setForbidden(true);
      return f;
    },
    async cleanup() {},
  };
});

metricsSourceContract("health-fake without containers", async () => {
  const source = buildMetrics();
  source.dropCapability("containers");
  return { source, fixtures: { up: { id: "h1", name: "docker-example-01" } }, async cleanup() {} };
});
