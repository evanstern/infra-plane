import { describe, expect, it } from "vitest";
import {
  ERROR_CODES,
  entityHealthSchema,
  findingSchema,
  healthCheckSchema,
  healthReportQuerySchema,
  healthReportSchema,
  healthSourceConfigSchema,
  metricsSampleSchema,
} from "../src/index.js";

const check = {
  id: "gatus-example:web_shop",
  source: "gatus-example",
  name: "shop",
  group: "docker-example-01",
  entity: null,
  kind: "http",
  intervalSec: 60,
  state: "up",
  since: "2026-12-11T10:00:00.000Z",
  last: { at: "2026-12-11T10:01:00.000Z", success: true, durationMs: 12, message: null },
  history: [{ at: "2026-12-11T10:01:00.000Z", success: true }],
};

describe("health wire schemas", () => {
  it("accepts a check, a sample, a finding and a report", () => {
    expect(healthCheckSchema.parse(check)).toEqual(check);
    const sample = {
      entity: null,
      name: "docker-example-01",
      status: "up",
      cpuPct: 3.5,
      memPct: 40,
      diskPct: null,
      at: "2026-12-11T10:01:00.000Z",
      source: "beszel-example",
    };
    expect(metricsSampleSchema.parse(sample)).toEqual(sample);
    const finding = {
      id: "silent:gatus-example:web_shop",
      kind: "silent",
      severity: "warning",
      entity: null,
      checkId: check.id,
      reason: "No result for 15 minutes.",
    };
    expect(findingSchema.parse(finding)).toEqual(finding);
    const report = {
      checks: [check],
      findings: [finding],
      metrics: [sample],
      sources: [
        { name: "gatus-example", kind: "gatus", reachable: true, readAt: null, error: null },
      ],
    };
    expect(healthReportSchema.parse(report)).toEqual(report);
    expect(entityHealthSchema.parse({ ...report, worst: "up" }).worst).toBe("up");
    expect(entityHealthSchema.parse({ ...report, worst: null }).worst).toBeNull();
  });

  it("rejects an unknown state, kind or finding kind, and a history over 50", () => {
    expect(healthCheckSchema.safeParse({ ...check, state: "broken" }).success).toBe(false);
    expect(healthCheckSchema.safeParse({ ...check, kind: "icmp" }).success).toBe(false);
    const long = Array.from({ length: 51 }, () => ({ at: "x", success: true }));
    expect(healthCheckSchema.safeParse({ ...check, history: long }).success).toBe(false);
    expect(
      findingSchema.safeParse({
        id: "a",
        kind: "other",
        severity: "warning",
        entity: null,
        checkId: null,
        reason: "r",
      }).success,
    ).toBe(false);
  });

  it("parses the report query and a sources-file entry", () => {
    expect(healthReportQuerySchema.parse({ state: "down", findingsOnly: true }).state).toBe("down");
    expect(healthReportQuerySchema.safeParse({ state: "weird" }).success).toBe(false);
    const cfg = healthSourceConfigSchema.parse({
      name: "gatus-example",
      kind: "gatus",
      url: "http://gatus.example.internal:8080",
      tokenEnv: "IP_HEALTH_GATUS_TOKEN",
      placement: { group: "host", name: "stack" },
      overrides: { "group/name": "vm:9001" },
      thresholds: { downAfter: 3 },
    });
    expect(cfg.kind).toBe("gatus");
    expect(
      healthSourceConfigSchema.parse({
        name: "g",
        kind: "gatus",
        usernameEnv: "IP_HEALTH_GATUS_USER",
        passwordEnv: "IP_HEALTH_GATUS_PASSWORD",
      }).usernameEnv,
    ).toBe("IP_HEALTH_GATUS_USER");
    expect(healthSourceConfigSchema.safeParse({ name: "x", kind: "nagios" }).success).toBe(false);
  });

  it("registers health.bad_entity as a 400, not retryable", () => {
    expect(ERROR_CODES["health.bad_entity"].status).toBe(400);
    expect(ERROR_CODES["health.bad_entity"].retryable).toBe(false);
  });
});
