// Spec 082 T001: a drill.run request names a VM by vmid, or a service by params.subject; never both.
import { describe, expect, it } from "vitest";
import { planChangeShape, refinePlanChange } from "../src/plans.js";

const schema = planChangeShape.superRefine(refinePlanChange);
const ok = (v: unknown): boolean => schema.safeParse(v).success;

describe("drill.run request shape", () => {
  it("takes a vmid, as before", () => {
    expect(ok({ action: "drill.run", vmid: 101 })).toBe(true);
    expect(ok({ action: "drill.run" })).toBe(false);
  });

  it("takes a service subject in params", () => {
    expect(ok({ action: "drill.run", params: { subject: "service:photos" } })).toBe(true);
    expect(
      ok({ action: "drill.run", params: { subject: "service:photos", backupId: "a/b" } }),
    ).toBe(true);
  });

  it("refuses both, a bad subject and host or workloadId", () => {
    expect(ok({ action: "drill.run", vmid: 101, params: { subject: "service:photos" } })).toBe(
      false,
    );
    for (const subject of ["vm:101", "service:", "service:../x", "photos", 5]) {
      expect(ok({ action: "drill.run", params: { subject } })).toBe(false);
    }
    expect(ok({ action: "drill.run", host: "h", params: { subject: "service:photos" } })).toBe(
      false,
    );
  });
});
