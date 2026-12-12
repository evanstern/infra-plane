// Spec 063 T001: the host.patch contract: the plan request's shape, the patch result and the
// host fingerprint.
import { describe, expect, it } from "vitest";
import {
  HOST_PATCH_SCOPES,
  hostPatchResultSchema,
  PLAN_STEP_KINDS,
  planChangeRequestSchema,
  planFingerprintSchema,
} from "../src/index.js";

const ok = (input: unknown) => planChangeRequestSchema.safeParse(input);

describe("plan_change for host.patch", () => {
  it("takes a vmid or a host entity, and a scope in params", () => {
    expect(ok({ action: "host.patch", vmid: 101, params: { scope: "security" } }).success).toBe(
      true,
    );
    expect(ok({ action: "host.patch", host: "vm:101", params: { scope: "all" } }).success).toBe(
      true,
    );
    expect(ok({ action: "host.patch", host: "node:pve-a", params: { scope: "all" } }).success).toBe(
      true,
    );
  });

  it("refuses no target, both targets, a workload id, a host that is not an entity, and a bad scope", () => {
    const bad = (input: unknown) => expect(ok(input).success).toBe(false);
    bad({ action: "host.patch", params: { scope: "all" } });
    bad({ action: "host.patch", vmid: 101, host: "vm:101", params: { scope: "all" } });
    bad({ action: "host.patch", vmid: 101, workloadId: "w", params: { scope: "all" } });
    bad({ action: "host.patch", host: "web", params: { scope: "all" } });
    bad({ action: "host.patch", vmid: 101, params: { scope: "kernel" } });
    bad({ action: "host.patch", vmid: 101, params: {} });
    bad({ action: "host.patch", vmid: 101 });
  });

  it("does not loosen other actions: host stays for workload actions only", () => {
    expect(ok({ action: "vm.reboot", vmid: 101, host: "vm:101" }).success).toBe(false);
  });
});

describe("patch result and fingerprint", () => {
  it("scopes are all and security", () => {
    expect([...HOST_PATCH_SCOPES]).toEqual(["all", "security"]);
  });

  it("a result is strict and bounded", () => {
    const base = {
      outcome: "succeeded",
      scope: "all",
      packageManager: "apt",
      exitStatus: 0,
      changed: [{ name: "curl", from: null, to: "8.0" }],
      changedCount: 1,
      rebootRequired: false,
      output: ["ok"],
    };
    expect(hostPatchResultSchema.safeParse(base).success).toBe(true);
    expect(hostPatchResultSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(
      hostPatchResultSchema.safeParse({
        ...base,
        changed: Array.from({ length: 201 }, () => base.changed[0]),
      }).success,
    ).toBe(false);
    expect(hostPatchResultSchema.safeParse({ ...base, output: Array(41).fill("x") }).success).toBe(
      false,
    );
  });

  it("the host fingerprint is a plan fingerprint, and hygiene.recollect is a step kind", () => {
    expect(
      planFingerprintSchema.safeParse({ pendingHash: "a".repeat(64), pending: 2, targetCounter: 0 })
        .success,
    ).toBe(true);
    expect(PLAN_STEP_KINDS).toContain("hygiene.recollect");
    expect(PLAN_STEP_KINDS).toContain("host.patch");
  });
});
