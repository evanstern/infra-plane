// The rollup metrics-history adapter over the Postgres record store (spec 130 SC2): the same
// contract the memory-store run in core uses, against the real `history-point` ring.
import { createRollupHistory } from "@infra-plane/core";
import { metricsHistoryContract } from "@infra-plane/core/test/contract";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll } from "vitest";
import { createPostgresStore, migrate } from "../src/index.js";

const HOUR_MS = 3_600_000;
const MIN = 60_000;
const T0 = Date.parse("2026-12-11T10:15:00.000Z");

let container: StartedPostgreSqlContainer;
let url: string;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18-alpine").start();
  url = container.getConnectionUri();
  await migrate(url);
}, 120_000);

afterAll(async () => {
  await container?.stop();
});

metricsHistoryContract("metrics-history rollup over postgres", async () => {
  const store = createPostgresStore({ connectionString: url });
  const clock = () => new Date(T0);
  const rollup = createRollupHistory({ name: "rollup-example", store, clock, retentionDays: 30 });
  rollup.watch("host:node-a", "cpu");
  const base = Math.floor(T0 / HOUR_MS) * HOUR_MS;
  for (let h = 8; h >= 1; h--) {
    await rollup.observe("host:node-a", "cpu", new Date(base - h * HOUR_MS + 5 * MIN), 10 + h);
  }
  await rollup.observe("host:node-a", "cpu", new Date(base + 5 * MIN), 5);
  return {
    source: rollup,
    now: clock,
    fixtures: {
      subject: "host:node-a",
      signal: "cpu",
      from: new Date(base - 8 * HOUR_MS),
      to: new Date(base),
    },
    cleanup: () => store.close(),
  };
});
