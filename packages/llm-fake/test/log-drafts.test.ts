// SC-002 (spec 061): ten sample questions draft the expected fields through the fake LLM, and none
// of them makes a store request before Run.
import { createLogService, type LogQueryPort, type LogWorld } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createFakeLlm, type FakeReply } from "../src/index.js";

// The fake LLM checks the deadline (clock + timeout) against the real time, so the clock must be
// the real time too: a fixed instant made every draft fail once the wall clock passed it.
const NOW = new Date();
const world: LogWorld = {
  nodes: ["pve-example-01"],
  vms: [{ vmid: 100, name: "vm-docker-example" }],
  hosts: [{ name: "docker-example-01", vmid: 100 }],
  stacks: [
    { host: "docker-example-01", name: "photos" },
    { host: "docker-example-01", name: "shop" },
  ],
  workloads: [],
  services: [
    { name: "photos", placement: { stack: "photos" } },
    { name: "shop", placement: { stack: "shop" } },
  ],
};

/** A store that fails the test if anything calls it. */
const requests: string[] = [];
const store: LogQueryPort = {
  name: "logs-example",
  kind: "recording",
  capabilities: () => ({ nativeQuery: false, language: null, retentionDays: null, labels: true }),
  compile: () => {
    requests.push("compile");
    return "";
  },
  query: async () => {
    requests.push("query");
    return { lines: [], more: false };
  },
  countOverTime: async () => {
    requests.push("countOverTime");
    return [];
  },
  queryNative: async () => {
    requests.push("queryNative");
    return { lines: [], more: false };
  },
};

const logs = (reading: string, over: object): Pick<FakeReply, "deltas"> & { kind: string } => ({
  kind: "logs",
  deltas: [
    JSON.stringify({
      kind: "logs",
      reading,
      entities: [],
      terms: [],
      exclude: [],
      level: null,
      window: null,
      from: null,
      to: null,
      metric: null,
      ...over,
    }),
  ],
});

interface Case {
  readonly question: string;
  readonly reply: object;
  readonly expectKind: "logs" | "metric";
  readonly expectQuery: object;
  readonly unplaced?: string[];
}

const cases: Case[] = [
  {
    question: "errors from the photos stack since 2 am",
    reply: { entities: ["service:photos"], terms: ["error"], from: "2026-12-12T01:00:00.000Z" },
    expectKind: "logs",
    expectQuery: {
      entities: ["service:photos"],
      terms: ["error"],
      from: "2026-12-12T01:00:00.000Z",
    },
  },
  {
    question: "warnings in the shop stack in the last hour",
    reply: { entities: ["stack:docker-example-01/shop"], level: "warn", window: "1h" },
    expectKind: "logs",
    expectQuery: { entities: ["stack:docker-example-01/shop"], level: "warn", window: "1h" },
  },
  {
    question: "what did the docker VM log in the last 15 minutes",
    reply: { entities: ["vm:100"], window: "15m" },
    expectKind: "logs",
    expectQuery: { entities: ["vm:100"], window: "15m" },
  },
  {
    question: "connection refused anywhere today but not healthcheck noise",
    reply: { terms: ["connection refused"], exclude: ["healthcheck"], window: "24h" },
    expectKind: "logs",
    expectQuery: { terms: ["connection refused"], exclude: ["healthcheck"], window: "24h" },
  },
  {
    question: "debug lines from the proxmox node this week",
    reply: { entities: ["node:pve-example-01"], level: "debug", window: "7d" },
    expectKind: "logs",
    expectQuery: { entities: ["node:pve-example-01"], level: "debug", window: "7d" },
  },
  {
    question: "timeouts on photos and shop yesterday afternoon",
    reply: {
      entities: ["service:photos", "service:shop"],
      terms: ["timeout"],
      from: "2026-12-11T12:00:00.000Z",
      to: "2026-12-11T17:00:00.000Z",
    },
    expectKind: "logs",
    expectQuery: {
      entities: ["service:photos", "service:shop"],
      terms: ["timeout"],
      from: "2026-12-11T12:00:00.000Z",
      to: "2026-12-11T17:00:00.000Z",
    },
  },
  {
    question: "errors from the billing service",
    reply: { entities: ["service:billing"], terms: ["error"], level: "error", window: "1h" },
    expectKind: "logs",
    expectQuery: { entities: ["service:billing"], terms: ["error"], level: "error", window: "1h" },
    unplaced: ["service:billing"],
  },
  {
    question: "is the docker VM short on memory",
    reply: { kind: "metric", metric: { entity: "vm:100", metric: "memory" } },
    expectKind: "metric",
    expectQuery: {},
  },
  {
    question: "how busy is the cpu on the docker host",
    reply: { kind: "metric", metric: { entity: "host:docker-example-01", metric: "cpu" } },
    expectKind: "metric",
    expectQuery: {},
  },
  {
    question: "disk space on the proxmox node",
    reply: { kind: "metric", metric: { entity: "node:pve-example-01", metric: "disk" } },
    expectKind: "metric",
    expectQuery: {},
  },
];

describe("ten sample questions (SC-002)", () => {
  const answers: FakeReply[] = cases.map((c) => ({
    match: `Question: ${c.question}`,
    deltas: logs("reading", c.reply).deltas ?? [],
  }));
  // A metric reply keeps the shared defaults, so build each from the same template.
  const llm = createFakeLlm({ answers });
  const svc = createLogService({
    store,
    world: async () => world,
    clock: () => NOW,
    // The model's deadline is the pinned clock plus the timeout, and the fake compares it with the
    // real time. A 10 s default made this block fail for good once real time passed NOW + 10 s.
    timeoutMs: 100 * 365 * 24 * 3_600_000,
    llm,
    timezone: "Europe/Berlin",
  });

  for (const c of cases) {
    it(`drafts: ${c.question}`, async () => {
      const d = await svc.draft({ question: c.question });
      expect(d.kind).toBe(c.expectKind);
      expect(d.query).toEqual(c.expectQuery);
      expect(d.unplaced).toEqual(c.unplaced ?? []);
      expect(d.question).toBe(c.question);
    });
  }

  it("made no store request for any of them", () => {
    expect(requests).toEqual([]);
    expect(llm.calls.length).toBeGreaterThanOrEqual(cases.length);
  });
});
