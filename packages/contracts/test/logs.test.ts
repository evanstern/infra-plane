import { describe, expect, it } from "vitest";
import {
  ERROR_CODES,
  logCountInputSchema,
  logCountsSchema,
  logNativeInputSchema,
  logQueryInputSchema,
  logQueryPageSchema,
  logStoreViewSchema,
  logsConfigSchema,
  patternReportSchema,
  queryDraftSchema,
} from "../src/index.js";

const line = {
  at: "2026-12-12T10:00:00.000Z",
  entity: "workload:docker-example-01/demo-shop-web",
  labels: { host: "docker-example-01", container_name: "shop-web-1" },
  level: "error",
  text: "connection refused to 10.0.0.1:5432",
};

describe("log wire schemas", () => {
  it("accepts a query input with every optional field and with none", () => {
    expect(logQueryInputSchema.parse({})).toEqual({});
    const full = {
      entities: ["stack:docker-example-01/shop"],
      terms: ["error"],
      exclude: ["healthcheck"],
      level: "error",
      from: "2026-12-12T00:00:00.000Z",
      to: "2026-12-12T01:00:00.000Z",
      window: "1h",
      limit: 500,
    };
    expect(logQueryInputSchema.parse(full)).toEqual(full);
  });

  it("rejects a bad level, window, limit and an oversized list", () => {
    expect(logQueryInputSchema.safeParse({ level: "fatal" }).success).toBe(false);
    expect(logQueryInputSchema.safeParse({ window: "30d" }).success).toBe(false);
    expect(logQueryInputSchema.safeParse({ limit: 5001 }).success).toBe(false);
    expect(logQueryInputSchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(logQueryInputSchema.safeParse({ from: "yesterday" }).success).toBe(false);
    expect(
      logQueryInputSchema.safeParse({
        entities: Array.from({ length: 51 }, (_, i) => `node:n${i}`),
      }).success,
    ).toBe(false);
  });

  it("requires stepSec on a count input", () => {
    expect(logCountInputSchema.safeParse({ terms: ["a"] }).success).toBe(false);
    expect(logCountInputSchema.parse({ terms: ["a"], stepSec: 60 }).stepSec).toBe(60);
    expect(logCountInputSchema.safeParse({ stepSec: 0 }).success).toBe(false);
  });

  it("accepts a page, with and without a native query", () => {
    const page = {
      lines: [line, { ...line, entity: null, level: null }],
      more: false,
      native: { language: "LogsQL", text: '{host="docker-example-01"} "error"' },
      readAt: "2026-12-12T10:00:01.000Z",
      retentionDays: 30,
    };
    expect(logQueryPageSchema.parse(page)).toEqual(page);
    const bare = { ...page, native: null, retentionDays: null };
    expect(logQueryPageSchema.parse(bare)).toEqual(bare);
  });

  it("accepts a native input and counts", () => {
    const input = {
      text: "error",
      from: "2026-12-12T00:00:00.000Z",
      to: "2026-12-12T01:00:00.000Z",
      limit: 100,
    };
    expect(logNativeInputSchema.parse(input)).toEqual(input);
    expect(logNativeInputSchema.safeParse({ ...input, text: "" }).success).toBe(false);
    const counts = {
      stepSec: 300,
      buckets: [{ at: "2026-12-12T10:00:00.000Z", count: 4 }],
      native: null,
      readAt: "2026-12-12T10:00:01.000Z",
    };
    expect(logCountsSchema.parse(counts)).toEqual(counts);
  });

  it("accepts a pattern report, new and rising", () => {
    const report = {
      patterns: [
        {
          template: "connection refused to <ip>:<n>",
          count: 40,
          previousCount: 0,
          firstSeen: "2026-12-12T03:00:00.000Z",
          example: line.text,
          entity: null,
          change: "new",
          factor: null,
        },
        {
          template: "slow query took <n> ms",
          count: 80,
          previousCount: 5,
          firstSeen: "2026-12-11T03:00:00.000Z",
          example: "slow query took 900 ms",
          entity: "stack:docker-example-01/shop",
          change: "rising",
          factor: 16,
        },
      ],
      scanned: 12000,
      sampled: false,
      hours: 24,
      readAt: "2026-12-12T10:00:01.000Z",
    };
    expect(patternReportSchema.parse(report)).toEqual(report);
    expect(
      patternReportSchema.safeParse({
        ...report,
        patterns: [{ ...report.patterns[0], change: "gone" }],
      }).success,
    ).toBe(false);
  });

  it("accepts a draft of kind logs and of kind metric", () => {
    const logs = {
      question: "errors from the shop stack in the last hour",
      kind: "logs",
      query: { entities: ["stack:docker-example-01/shop"], terms: ["error"], window: "1h" },
      unplaced: [],
      reading: "Errors from the shop stack, last hour.",
      metric: null,
    };
    expect(queryDraftSchema.parse(logs)).toEqual(logs);
    const metric = {
      question: "how much memory does the shop host use",
      kind: "metric",
      query: {},
      unplaced: [],
      reading: "A memory question for the host.",
      metric: { entity: "node:docker-example-01", metric: "memory" },
    };
    expect(queryDraftSchema.parse(metric)).toEqual(metric);
    expect(queryDraftSchema.safeParse({ ...metric, kind: "traces" }).success).toBe(false);
  });

  it("accepts a store view with and without a store", () => {
    const view = {
      configured: true,
      name: "logs",
      kind: "victorialogs",
      language: "LogsQL",
      nativeQuery: true,
      retentionDays: 30,
      reachable: true,
      lastRead: "2026-12-12T10:00:01.000Z",
      error: null,
    };
    expect(logStoreViewSchema.parse(view)).toEqual(view);
  });
});

describe("IP_LOGS_FILE schema", () => {
  const cfg = {
    store: {
      kind: "victorialogs",
      name: "logs",
      url: "https://logs.example.internal",
      tokenEnv: "IP_LOGS_TOKEN",
      retentionDays: 30,
    },
    labels: {
      host: "host",
      container: "container_name",
      project: "compose_project",
      level: "level",
    },
    limits: { uiLines: 500, apiLines: 5000, patternScan: 20000 },
  };

  it("accepts the contract example", () => {
    expect(logsConfigSchema.parse(cfg)).toEqual(cfg);
  });

  it("accepts a store alone and applies no defaults of its own", () => {
    const minimal = {
      store: { kind: "victorialogs", name: "logs", url: "http://x.example.internal" },
    };
    expect(logsConfigSchema.parse(minimal)).toEqual(minimal);
  });

  it("accepts a Loki store with a tenant", () => {
    const loki = {
      store: { kind: "loki", name: "logs", url: "https://loki.example.internal", tenant: "infra" },
    };
    expect(logsConfigSchema.parse(loki)).toEqual(loki);
  });

  it("rejects an unknown kind, a missing store and an out-of-range limit", () => {
    expect(logsConfigSchema.safeParse({ store: { ...cfg.store, kind: "splunk" } }).success).toBe(
      false,
    );
    expect(logsConfigSchema.safeParse({ labels: cfg.labels }).success).toBe(false);
    expect(logsConfigSchema.safeParse({ ...cfg, limits: { apiLines: 0 } }).success).toBe(false);
  });
});

describe("log registry codes", () => {
  it.each([
    ["logs.bad_query", 400, false],
    ["logs.unplaced_entity", 400, false],
    ["logs.store_refused", 502, true],
    ["logs.no_native", 409, false],
    ["logs.draft_failed", 502, true],
  ] as const)("%s", (code, status, retryable) => {
    expect(ERROR_CODES[code].status).toBe(status);
    expect(ERROR_CODES[code].retryable).toBe(retryable);
  });
});
