import { describe, expect, it } from "vitest";
import {
  captureFingerprint,
  driftFields,
  FINGERPRINT_FIELDS,
  type Fingerprint,
} from "../src/domain/fingerprint.js";
import type { Vm } from "../src/ports/hypervisor.js";

const base: Fingerprint = {
  status: "running",
  node: "node-a",
  name: "web",
  lock: null,
  configDigest: "d1",
  targetCounter: 3,
  snapshotPresent: true,
};

const changed: Record<keyof Fingerprint, unknown> = {
  status: "stopped",
  node: "node-b",
  name: "renamed",
  lock: "backup",
  configDigest: "d2",
  targetCounter: 4,
  snapshotPresent: false,
};

describe("driftFields", () => {
  it("returns [] for an identical fingerprint", () => {
    expect(driftFields(base, { ...base })).toEqual([]);
  });

  it("returns ['missing'] when the VM is gone", () => {
    expect(driftFields(base, null)).toEqual(["missing"]);
  });

  it.each(FINGERPRINT_FIELDS)("reports a change in %s alone", (field) => {
    const current = { ...base, [field]: changed[field] } as Fingerprint;
    expect(driftFields(base, current)).toEqual([field]);
  });

  it("reports every changed field", () => {
    const current = { ...base, status: "stopped", lock: "backup" } as Fingerprint;
    expect(driftFields(base, current)).toEqual(["status", "lock"]);
  });

  it("treats null and a value as different", () => {
    expect(driftFields({ ...base, lock: null }, { ...base, lock: "x" })).toEqual(["lock"]);
    expect(driftFields({ ...base, snapshotPresent: null }, base)).toEqual(["snapshotPresent"]);
  });
});

describe("captureFingerprint", () => {
  it("copies the VM fields, the counter and the snapshot flag", () => {
    const vm = {
      ref: { node: "n", vmid: 1 },
      name: "x",
      status: "running",
      lock: "backup",
      configDigest: "dd",
    } as unknown as Vm;
    expect(captureFingerprint(vm, 7)).toEqual({
      status: "running",
      node: "n",
      name: "x",
      lock: "backup",
      configDigest: "dd",
      targetCounter: 7,
      snapshotPresent: null,
    });
    expect(captureFingerprint(vm, 7, true).snapshotPresent).toBe(true);
  });
});
