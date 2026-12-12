import { logQueryContract } from "@infra-plane/core/test/contract";
import { createFakeLogStore, type FakeLogSeed } from "../src/index.js";

const MIN = 60;
const seeds = (): FakeLogSeed[] => [
  // The selector: container shop-web-1, six lines in the last two hours.
  ...[
    { age: 5 * MIN, level: "error", text: "error: payment gateway timeout after 3000ms" },
    { age: 20 * MIN, level: "info", text: "GET /items/4 200 in 12ms" },
    { age: 50 * MIN, level: "error", text: "error: payment gateway timeout after 3100ms" },
    { age: 70 * MIN, level: "warn", text: "slow query took 900 ms" },
    { age: 90 * MIN, level: "info", text: "GET /items/9 200 in 9ms" },
    { age: 110 * MIN, level: null, text: "started worker 7" },
  ].map(
    (l): FakeLogSeed => ({
      ageSec: l.age,
      labels: { host: "docker-example-01", container_name: "shop-web-1" },
      level: l.level as FakeLogSeed["level"],
      text: l.text,
    }),
  ),
  {
    ageSec: 10 * MIN,
    labels: { host: "docker-example-01", container_name: "shop-cache-1" },
    level: "info",
    text: "cache warm",
  },
  {
    ageSec: 30 * MIN,
    labels: { host: "docker-example-01", container_name: "shop-cache-1" },
    level: "warn",
    text: "cache miss ratio high",
  },
];

// Seeds are stamped at absolute instants fixed by `at`, never resolved against the live clock per
// read: the contract's window and its `limit` comparisons must see the same timestamps every query.
const make = (at: Date, over: { retentionDays?: number } = {}) => {
  const store = createFakeLogStore({ name: "logs-example", lines: [], ...over });
  for (const l of seeds())
    store.add({
      labels: { ...l.labels },
      level: l.level,
      text: l.text,
      at: new Date(at.getTime() - l.ageSec * 1000),
    });
  return store;
};

logQueryContract("logs-fake", async () => {
  const to = new Date();
  return {
    source: make(to, { retentionDays: 30 }),
    fixtures: {
      from: new Date(to.getTime() - 3 * 3600_000),
      to,
      selector: { label: "container_name", value: "shop-web-1" },
      selectorLines: 6,
      otherSelector: { label: "container_name", value: "shop-cache-1" },
      sharedSelector: { label: "host", value: "docker-example-01" },
      term: "error",
      termLines: 2,
      level: "error",
      nativeOk: '{container_name="shop-web-1"}',
      nativeBad: '{container_name="shop-web-1"',
    },
    unreachable: () => {
      const s = make(to);
      s.setUnreachable(true);
      return s;
    },
    forbidden: () => {
      const s = make(to);
      s.setForbidden(true);
      return s;
    },
    async cleanup() {},
  };
});

logQueryContract("logs-fake without native queries", async () => {
  const to = new Date();
  const source = make(to);
  source.dropCapability("nativeQuery");
  return {
    source,
    fixtures: {
      from: new Date(to.getTime() - 3 * 3600_000),
      to,
      selector: { label: "container_name", value: "shop-web-1" },
      selectorLines: 6,
    },
    async cleanup() {},
  };
});
