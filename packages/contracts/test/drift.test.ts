import { describe, expect, it } from "vitest";
import {
  DRIFT_FINDING_KINDS,
  DRIFT_STATES,
  driftFindingSchema,
  driftReportSchema,
  driftStateSchema,
  ERROR_CODES,
  factDisagreementSchema,
  stackDriftSchema,
  workloadSchema,
} from "../src/index.js";

const finding = {
  kind: "image-differs",
  unit: "web",
  declared: "example.internal/web:1.4",
  actual: "example.internal/web:1.5",
  sourceId: "repo",
};
const stack = {
  host: "docker-example-01",
  stack: "shop",
  declared: "in-sync",
  onHost: null,
  running: "drifted",
  findings: [finding],
  units: [
    {
      unit: "web",
      declared: "example.internal/web:1.4",
      onHost: null,
      running: "example.internal/web:1.5",
    },
  ],
};

describe("drift wire shapes", () => {
  it("lists the four pill states and the nine finding kinds", () => {
    expect([...DRIFT_STATES]).toEqual(["in-sync", "drifted", "missing", "unknown"]);
    expect([...DRIFT_FINDING_KINDS]).toEqual([
      "undeclared",
      "not-running",
      "image-differs",
      "unit-missing",
      "unit-extra",
      "host-differs",
      "on-host-differs",
      "conflicting-declarations",
      "unresolved-variable",
    ]);
    expect(driftStateSchema.safeParse("in-sync").success).toBe(true);
    expect(driftStateSchema.safeParse("fine").success).toBe(false);
  });

  it("accepts a finding and refuses an unknown kind", () => {
    expect(driftFindingSchema.safeParse(finding).success).toBe(true);
    expect(driftFindingSchema.safeParse({ ...finding, kind: "wobbly" }).success).toBe(false);
    expect(
      driftFindingSchema.safeParse({
        kind: "undeclared",
        unit: null,
        declared: null,
        actual: null,
        sourceId: null,
      }).success,
    ).toBe(true);
  });

  it("accepts a stack row; the On host and Running columns may be absent (null)", () => {
    expect(stackDriftSchema.safeParse(stack).success).toBe(true);
    expect(stackDriftSchema.safeParse({ ...stack, running: null }).success).toBe(true);
    expect(stackDriftSchema.safeParse({ ...stack, declared: null }).success).toBe(false);
  });

  it("accepts a report with its sources", () => {
    const report = {
      stacks: [stack],
      sources: [
        {
          id: "repo",
          adapter: "iac-dir",
          role: "declared",
          ok: false,
          error: "services/a/b/compose.yaml:3: bad indent",
          readAt: "2026-12-12T10:00:00.000Z",
        },
      ],
      readAt: "2026-12-12T10:00:00.000Z",
    };
    expect(driftReportSchema.safeParse(report).success).toBe(true);
    expect(driftReportSchema.safeParse({ ...report, sources: [{ id: "x" }] }).success).toBe(false);
  });

  it("accepts a fact disagreement of either fact", () => {
    for (const fact of ["placement", "image"]) {
      expect(
        factDisagreementSchema.safeParse({ service: "shop", fact, stated: "a", live: "b" }).success,
      ).toBe(true);
    }
    expect(
      factDisagreementSchema.safeParse({ service: "shop", fact: "owner", stated: "a", live: "b" })
        .success,
    ).toBe(false);
  });

  it("registers drift.not_found as a 404", () => {
    expect(ERROR_CODES["drift.not_found"].status).toBe(404);
    expect(ERROR_CODES["drift.not_found"].retryable).toBe(false);
  });
});

describe("workload unit", () => {
  const workload = {
    host: "docker-example-01",
    stack: "web",
    id: "c0ffee",
    name: "web-1",
    image: null,
    state: "running",
    health: null,
    startedAt: null,
    restartCount: null,
    observedAt: "2026-12-12T10:00:00.000Z",
  };
  it("is optional and may be null or a name", () => {
    expect(workloadSchema.safeParse(workload).success).toBe(true);
    expect(workloadSchema.safeParse({ ...workload, unit: null }).success).toBe(true);
    expect(workloadSchema.parse({ ...workload, unit: "web" }).unit).toBe("web");
    expect(workloadSchema.safeParse({ ...workload, unit: 3 }).success).toBe(false);
  });
});
