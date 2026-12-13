// Spec 129: the discovery plan actions, target, fingerprint and the IP_DISCOVERY_FILE schema.
import { describe, expect, it } from "vitest";
import {
  deviceAdoptParamsSchema,
  discoveryFileSchema,
  discoveryFingerprintSchema,
  discoveryPlanTargetSchema,
  isDiscoveryPlanAction,
  PLAN_ACTIONS,
  planChangeRequestSchema,
  planTargetSchema,
  TIMELINE_KINDS,
} from "../src/index.js";

describe("discovery on the wire", () => {
  it("appends the three actions last, in order", () => {
    expect(PLAN_ACTIONS.slice(-3)).toEqual(["network.scan", "device.adopt", "device.ignore"]);
    expect(isDiscoveryPlanAction("device.adopt")).toBe(true);
    expect(isDiscoveryPlanAction("cert.renew")).toBe(false);
    for (const k of ["device.found", "device.adopted", "device.ignored", "network.scanned"]) {
      expect(TIMELINE_KINDS).toContain(k);
    }
  });

  it("requests with params only", () => {
    const ok = (v: unknown) => planChangeRequestSchema.safeParse(v).success;
    expect(ok({ action: "network.scan", params: { subnet: "192.0.2.0/24" } })).toBe(true);
    expect(ok({ action: "network.scan" })).toBe(false);
    expect(ok({ action: "device.ignore", params: { key: "02-00-00-00-00-01" } })).toBe(true);
    expect(ok({ action: "device.ignore", vmid: 9001, params: { key: "x" } })).toBe(false);
  });

  it("has a target and fingerprint the plan schemas accept", () => {
    const t = {
      kind: "discovery",
      subject: "device",
      key: "02-00-00-00-00-01",
      name: "d",
      vmid: null,
    };
    expect(discoveryPlanTargetSchema.safeParse(t).success).toBe(true);
    expect(planTargetSchema.safeParse(t).success).toBe(true);
    expect(
      discoveryFingerprintSchema.safeParse({
        discoveryHash: "a",
        subject: "scan",
        targetCounter: 1,
      }).success,
    ).toBe(true);
  });

  it("checks adopt params", () => {
    const base = { key: "02-00-00-00-00-01", name: "printer", purpose: "prints" };
    expect(deviceAdoptParamsSchema.safeParse(base).success).toBe(true);
    expect(deviceAdoptParamsSchema.safeParse({ ...base, name: "Bad Name" }).success).toBe(false);
  });
});

describe("IP_DISCOVERY_FILE", () => {
  it("accepts a minimal file and refuses a scan subnet without a scan instance", () => {
    expect(
      discoveryFileSchema.safeParse({ instances: [{ name: "a", kind: "fake" }] }).success,
    ).toBe(true);
    const bad = discoveryFileSchema.safeParse({
      instances: [{ name: "h", kind: "hypervisor" }],
      scan: { subnets: [{ cidr: "192.0.2.0/24" }] },
    });
    expect(bad.success).toBe(false);
  });

  it("refuses unknown keys and duplicate names", () => {
    expect(discoveryFileSchema.safeParse({ instances: [], extra: 1 }).success).toBe(false);
    expect(
      discoveryFileSchema.safeParse({
        instances: [
          { name: "a", kind: "fake" },
          { name: "a", kind: "runtime" },
        ],
      }).success,
    ).toBe(false);
  });
});
