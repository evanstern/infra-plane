// ADR-0131: the wire shapes of a run's one approval.
import { describe, expect, it } from "vitest";
import {
  APPROVAL_VIA,
  planDecisionRequestSchema,
  runbookRunApprovalSchema,
  runbookRunApproveRequestSchema,
  runbookStepRequestSchema,
} from "../src/index.js";

const sha = "a".repeat(64);

describe("run approval contracts", () => {
  it("names runbook-run as a place an approval was given", () => {
    expect(APPROVAL_VIA).toContain("runbook-run");
  });

  it("a client cannot send runbook-run as the via of a plan decision", () => {
    expect(planDecisionRequestSchema.safeParse({ planVersion: 1, via: "chat" }).success).toBe(true);
    expect(
      planDecisionRequestSchema.safeParse({ planVersion: 1, via: "runbook-run" }).success,
    ).toBe(false);
  });

  it("the approve request echoes each command as shown, and needs at least one", () => {
    const ok = runbookRunApproveRequestSchema.safeParse({
      fingerprints: [{ step: 0, commandSha256: sha, host: "vm:101", account: "ip-runbook" }],
    });
    expect(ok.success).toBe(true);
    expect(runbookRunApproveRequestSchema.safeParse({ fingerprints: [] }).success).toBe(false);
    expect(
      runbookRunApproveRequestSchema.safeParse({
        fingerprints: [{ step: 0, commandSha256: "nope", host: "vm:101", account: "x" }],
      }).success,
    ).toBe(false);
  });

  it("a run approval carries who, when, what it covers and where it stands", () => {
    const v = runbookRunApprovalSchema.parse({
      id: "urn:infra-plane:run-approval:1",
      by: { subject: "op", issuer: "iss", displayName: "Op" },
      at: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-01T00:15:00.000Z",
      covers: [{ step: 0, fingerprint: sha }],
      state: "live",
    });
    expect(v.endedReason).toBeNull();
    expect(runbookRunApprovalSchema.safeParse({ ...v, state: "weird" }).success).toBe(false);
  });

  it("a step request may ask to use the run approval", () => {
    expect(runbookStepRequestSchema.parse({ toNextWrite: true, useRunApproval: true })).toEqual({
      toNextWrite: true,
      useRunApproval: true,
    });
  });
});
