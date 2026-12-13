// Spec 111: the cert.renew plan action, its renewal entries, target, fingerprint and results.
import { describe, expect, it } from "vitest";
import {
  CERT_RENEWAL_OUTPUT_TAIL_MAX,
  certRenewalEntrySchema,
  certRenewalFileSchema,
  certRenewalFingerprintSchema,
  certRenewalPlanTargetSchema,
  certRenewalResultSchema,
  certRenewParamsSchema,
  isCertRenewPlanAction,
  PLAN_ACTIONS,
  planChangeRequestSchema,
  planFingerprintSchema,
  planTargetSchema,
  TIMELINE_KINDS,
} from "../src/index.js";

const entry = {
  id: "www",
  item: "demo:certificate:www.example.internal:443",
  host: "vm:9001",
  account: "runbook",
  renew: ["certbot", "renew"],
};

describe("cert.renew on the wire", () => {
  it("is the last plan action", () => {
    expect(PLAN_ACTIONS.at(-4)).toBe("cert.renew");
    expect(isCertRenewPlanAction("cert.renew")).toBe(true);
    expect(isCertRenewPlanAction("host.command")).toBe(false);
    expect(TIMELINE_KINDS).toContain("cert.renewed");
  });

  it("is requested with params.item and no vmid, host or workload", () => {
    const ok = (v: unknown) => planChangeRequestSchema.safeParse(v).success;
    expect(ok({ action: "cert.renew", params: { item: "x" } })).toBe(true);
    expect(ok({ action: "cert.renew" })).toBe(false);
    expect(ok({ action: "cert.renew", params: {} })).toBe(false);
    expect(ok({ action: "cert.renew", host: "vm:9001", params: { item: "x" } })).toBe(false);
    expect(ok({ action: "cert.renew", vmid: 9001, params: { item: "x" } })).toBe(false);
    expect(certRenewParamsSchema.safeParse({ item: "x", extra: 1 }).success).toBe(false);
  });

  it("has a target and a fingerprint the plan schemas accept", () => {
    const target = {
      kind: "cert-renewal",
      renewalId: "www",
      item: "x",
      entity: "vm:9001",
      account: "runbook",
      name: "www.example.internal:443",
      vmid: 9001,
    };
    expect(certRenewalPlanTargetSchema.safeParse(target).success).toBe(true);
    expect(planTargetSchema.safeParse(target).success).toBe(true);
    const fp = {
      notAfter: "2026-12-20T00:00:00.000Z",
      commandsSha256: "a".repeat(64),
      timeoutSec: 120,
      account: "runbook",
      targetCounter: 1,
    };
    expect(certRenewalFingerprintSchema.safeParse(fp).success).toBe(true);
    expect(planFingerprintSchema.safeParse(fp).success).toBe(true);
  });
});

describe("renewal entries", () => {
  it("take argv lists, a runbook account and a bounded timeout", () => {
    expect(certRenewalEntrySchema.safeParse(entry).success).toBe(true);
    expect(
      certRenewalEntrySchema.safeParse({
        ...entry,
        reload: ["systemctl", "reload", "x"],
        timeoutSec: 30,
      }).success,
    ).toBe(true);
    for (const bad of [
      { ...entry, renew: [] },
      { ...entry, renew: "certbot renew" },
      { ...entry, renew: ["a\0b"] },
      { ...entry, account: "root" },
      { ...entry, host: "example.internal" },
      { ...entry, timeoutSec: 0 },
      { ...entry, timeoutSec: 601 },
      { ...entry, extra: 1 },
    ]) {
      expect(certRenewalEntrySchema.safeParse(bad).success).toBe(false);
    }
  });

  it("refuse a duplicate id or two entries for one item", () => {
    expect(certRenewalFileSchema.safeParse({ entries: [entry] }).success).toBe(true);
    expect(certRenewalFileSchema.safeParse({ entries: [entry, entry] }).success).toBe(false);
    expect(
      certRenewalFileSchema.safeParse({ entries: [entry, { ...entry, id: "other" }] }).success,
    ).toBe(false);
  });

  it("cap a step's output tail", () => {
    const step = { name: "renew", exitCode: 1, outputTail: "x" };
    expect(certRenewalResultSchema.safeParse({ steps: [step] }).success).toBe(true);
    expect(
      certRenewalResultSchema.safeParse({
        steps: [{ ...step, outputTail: "x".repeat(CERT_RENEWAL_OUTPUT_TAIL_MAX + 1) }],
      }).success,
    ).toBe(false);
  });
});
