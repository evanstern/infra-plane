import { describe, expect, it } from "vitest";
import {
  CONFIG_DRIFT_STATES,
  DRIFT_EVIDENCE_KINDS,
  driftCheckSchema,
  driftChecksQuerySchema,
  driftEvidenceKindSchema,
  driftReportSchema,
  IAC_ERROR_WORDS,
  iacWorkspaceFindingSchema,
  reconcileSettingSchema,
  reconcileSwitchBodySchema,
  reconcileViewSchema,
} from "../src/index.js";

const stack = {
  host: "docker-example-01",
  stack: "shop",
  declared: "in-sync",
  onHost: null,
  running: "in-sync",
  findings: [],
  units: [],
};
const check = {
  id: "urn:infra-plane:drift-check:1",
  startedAt: "2026-12-12T10:00:00.000Z",
  finishedAt: "2026-12-12T10:00:05.000Z",
  outcome: "succeeded",
  scheduleRunId: null,
  stacks: [
    {
      key: "docker-example-01/shop",
      stack,
      config: { state: "drifted", reason: null, diff: "-a\n+b\n", revision: "r1" },
      skipped: null,
    },
  ],
  workspaces: [
    {
      id: "lab",
      state: "drifted",
      errorWord: null,
      resources: [
        { addr: "example_vm.web", action: "update", attributes: ["memory"], sensitive: false },
      ],
    },
  ],
  reconcile: [{ stack: "docker-example-01/shop", planId: null, reason: "not opted in" }],
};

describe("drift-check wire shapes", () => {
  it("lists the error words and config states", () => {
    expect([...IAC_ERROR_WORDS]).toEqual([
      "timeout",
      "not-installed",
      "exit-error",
      "unparseable",
      "unreachable",
    ]);
    expect([...CONFIG_DRIFT_STATES]).toEqual(["in-sync", "drifted", "not-checked", "failed"]);
  });

  it("accepts a record and defaults the optional parts", () => {
    const parsed = driftCheckSchema.parse(check);
    expect(parsed.error).toBeNull();
    expect(parsed.workspaces[0]?.detailsUnavailable).toBe(false);
  });

  it("refuses an unknown error word and a skip reason it does not know", () => {
    expect(
      iacWorkspaceFindingSchema.safeParse({
        id: "lab",
        state: "failed",
        errorWord: "oops",
        resources: [],
      }).success,
    ).toBe(false);
    const bad = { ...check, stacks: [{ ...check.stacks[0], skipped: "busy" }] };
    expect(driftCheckSchema.safeParse(bad).success).toBe(false);
  });

  it("types evidence kinds as stack and config", () => {
    expect([...DRIFT_EVIDENCE_KINDS]).toEqual(["stack", "config"]);
    expect(driftEvidenceKindSchema.safeParse("iac").success).toBe(false);
  });

  it("lets the drift report carry the last check and the workspaces, and still parse without", () => {
    const base = { stacks: [stack], sources: [], readAt: "2026-12-12T10:00:00.000Z" };
    expect(driftReportSchema.safeParse(base).success).toBe(true);
    const full = driftReportSchema.parse({
      ...base,
      lastCheck: { id: "c1", finishedAt: "2026-12-12T10:00:05.000Z", outcome: "succeeded" },
      workspaces: check.workspaces,
    });
    expect(full.lastCheck?.id).toBe("c1");
    expect(full.workspaces?.[0]?.id).toBe("lab");
  });

  it("bounds the list limit and shapes the reconcile surfaces", () => {
    expect(driftChecksQuerySchema.parse({ limit: "5" }).limit).toBe(5);
    expect(driftChecksQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(reconcileSwitchBodySchema.safeParse({ enabled: "yes" }).success).toBe(false);
    const setting = {
      stack: "docker-example-01/shop",
      enabled: true,
      setBy: "operator",
      setAt: "2026-12-12T10:00:00.000Z",
    };
    expect(reconcileSettingSchema.safeParse(setting).success).toBe(true);
    expect(
      reconcileViewSchema.safeParse({
        stack: setting.stack,
        setting,
        effective: true,
        source: "setting",
      }).success,
    ).toBe(true);
  });
});
