// Spec 119: the host.command plan action, its params, target, fingerprint and result.
import { describe, expect, it } from "vitest";
import {
  HOST_COMMAND_MAX_CHARS,
  HOST_COMMAND_OUTPUT_MAX,
  hostCommandFingerprintSchema,
  hostCommandParamsSchema,
  hostCommandPlanTargetSchema,
  hostCommandResultSchema,
  hostCommandRunSchema,
  isHostCommandPlanAction,
  PLAN_ACTIONS,
  planChangeRequestSchema,
  planFingerprintSchema,
  planTargetSchema,
} from "../src/index.js";

const params = { command: "uptime", timeoutSec: 30, runId: "urn:r", stepIndex: 3 };

describe("host.command on the wire", () => {
  it("is the last plan action but node.updates.refresh and cert.renew, and the only host-command one", () => {
    expect(PLAN_ACTIONS.at(-3)).toBe("host.command");
    expect(isHostCommandPlanAction("host.command")).toBe(true);
    expect(isHostCommandPlanAction("host.patch")).toBe(false);
  });

  it("is requested with a host and params, never a vmid or a workload", () => {
    const ok = (v: unknown) => planChangeRequestSchema.safeParse(v).success;
    expect(ok({ action: "host.command", host: "vm:9004", params })).toBe(true);
    expect(ok({ action: "host.command", host: "node:node-b", params })).toBe(true);
    expect(ok({ action: "host.command", params })).toBe(false);
    expect(ok({ action: "host.command", vmid: 9004, host: "vm:9004", params })).toBe(false);
    expect(ok({ action: "host.command", host: "vm:9004", workloadId: "w", params })).toBe(false);
  });

  it("params are strict, bounded text and a timeout of 1 to 600 seconds", () => {
    expect(hostCommandParamsSchema.safeParse(params).success).toBe(true);
    for (const bad of [
      { ...params, command: "" },
      { ...params, command: "x".repeat(HOST_COMMAND_MAX_CHARS + 1) },
      { ...params, timeoutSec: 0 },
      { ...params, timeoutSec: 601 },
      { ...params, extra: 1 },
    ]) {
      expect(hostCommandParamsSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("has a target and a fingerprint the plan schema accepts", () => {
    const target = {
      kind: "host-command",
      entity: "vm:9004",
      account: "ip-runbook",
      runId: "urn:r",
      stepIndex: 3,
      name: "vm:9004",
      vmid: 9004,
    };
    expect(hostCommandPlanTargetSchema.safeParse(target).success).toBe(true);
    expect(planTargetSchema.safeParse(target).success).toBe(true);
    expect(planTargetSchema.safeParse({ ...target, vmid: null }).success).toBe(true);
    const fp = {
      commandSha256: "a".repeat(64),
      timeoutSec: 30,
      account: "ip-runbook",
      accountPresent: true,
      targetCounter: 1,
    };
    expect(hostCommandFingerprintSchema.safeParse(fp).success).toBe(true);
    expect(planFingerprintSchema.safeParse(fp).success).toBe(true);
  });

  it("caps each output stream at 50,000 characters and takes any exit code as a result", () => {
    const base = { exitCode: 2, stdout: "", stderr: "x", durationMs: 5, truncated: false };
    expect(hostCommandResultSchema.safeParse(base).success).toBe(true);
    expect(hostCommandResultSchema.safeParse({ ...base, exitCode: -1 }).success).toBe(true);
    expect(
      hostCommandResultSchema.safeParse({
        ...base,
        stdout: "x".repeat(HOST_COMMAND_OUTPUT_MAX + 1),
      }).success,
    ).toBe(false);
  });

  it("a stored run may hold a host error word instead of an exit code", () => {
    const run = {
      planId: "urn:p",
      entity: "vm:9004",
      account: "ip-runbook",
      exitCode: null,
      durationMs: null,
      stdout: "",
      stderr: "",
      truncated: false,
      error: "unreachable",
      errorMessage: "the host could not be reached over SSH",
    };
    expect(hostCommandRunSchema.safeParse(run).success).toBe(true);
    expect(hostCommandRunSchema.safeParse({ ...run, error: "other" }).success).toBe(false);
  });
});
