// Spec 050 T001: safety snapshots are recognisable (D4) and the keep rule (D5) is a pure function.
import { describe, expect, it } from "vitest";
import { createInventoryService } from "../src/app/inventory.js";
import { listVmSnapshots } from "../src/app/surface-views.js";
import {
  DEFAULT_KEEP_RULE,
  isSafetySnapshotName,
  type KeepRule,
  safetyPastKeepRule,
  safetyPlanId,
  safetySnapshotDescription,
} from "../src/domain/safety-snapshots.js";
import { makeHarness } from "./support/harness.js";

const NOW = new Date("2026-12-12T12:00:00.000Z");
const daysAgo = (d: number): Date => new Date(NOW.getTime() - d * 86_400_000);
const PLAN = "urn:infra-plane:plan:0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b";

describe("safety snapshot names and descriptions", () => {
  it("a safety snapshot is one whose name starts with ip-safety-", () => {
    expect(isSafetySnapshotName("ip-safety-0a1b2c3d")).toBe(true);
    expect(isSafetySnapshotName("before-upgrade")).toBe(false);
    expect(isSafetySnapshotName("my-ip-safety-1")).toBe(false);
  });

  it("reads the plan id back from the description, and null when there is none", () => {
    expect(safetyPlanId(safetySnapshotDescription(PLAN))).toBe(PLAN);
    expect(safetySnapshotDescription(PLAN)).toBe(`infra-plane safety snapshot before plan ${PLAN}`);
    // Taken before this card: the old rollback wording still names its plan.
    expect(safetyPlanId(`infra-plane ${PLAN}: before rollback to snap1`)).toBe(PLAN);
    expect(safetyPlanId("")).toBeNull();
    expect(safetyPlanId("hand-made, before the upgrade")).toBeNull();
  });
});

describe("safetyPastKeepRule", () => {
  const rule: KeepRule = { keep: 3, maxAgeDays: 30 };
  const snap = (name: string, age: number) => ({ name, takenAt: daysAgo(age) });

  it("defaults to keeping 3 for 30 days", () => {
    expect(DEFAULT_KEEP_RULE).toEqual({ keep: 3, maxAgeDays: 30 });
  });

  it("five safety snapshots, keep 3: the two oldest are past the rule", () => {
    const snaps = [1, 2, 3, 4, 5].map((d) => snap(`ip-safety-0000000${d}`, d));
    expect([...safetyPastKeepRule(snaps, rule, NOW)].sort()).toEqual([
      "ip-safety-00000004",
      "ip-safety-00000005",
    ]);
  });

  it("does not depend on the order the hypervisor lists them in", () => {
    const snaps = [4, 1, 5, 3, 2].map((d) => snap(`ip-safety-0000000${d}`, d));
    expect([...safetyPastKeepRule(snaps, rule, NOW)].sort()).toEqual([
      "ip-safety-00000004",
      "ip-safety-00000005",
    ]);
  });

  it("counts only safety snapshots: the operator's are never past the rule", () => {
    const snaps = [
      snap("before-upgrade", 400),
      snap("ip-safety-00000001", 1),
      snap("also-mine", 300),
      snap("ip-safety-00000002", 2),
    ];
    expect(safetyPastKeepRule(snaps, rule, NOW).size).toBe(0);
    const many = [...snaps, snap("ip-safety-00000003", 3), snap("ip-safety-00000004", 4)];
    expect([...safetyPastKeepRule(many, rule, NOW)]).toEqual(["ip-safety-00000004"]);
  });

  it("a snapshot older than the maximum age is past the rule even inside the keep count", () => {
    const snaps = [snap("ip-safety-00000001", 1), snap("ip-safety-00000002", 31)];
    expect([...safetyPastKeepRule(snaps, rule, NOW)]).toEqual(["ip-safety-00000002"]);
    expect(safetyPastKeepRule([snap("ip-safety-00000003", 30)], rule, NOW).size).toBe(0);
  });

  it("the newest safety snapshot is never past the rule, whatever its age", () => {
    const snaps = [snap("ip-safety-00000001", 200), snap("ip-safety-00000002", 100)];
    expect([...safetyPastKeepRule(snaps, rule, NOW)]).toEqual(["ip-safety-00000001"]);
    expect(safetyPastKeepRule([snap("ip-safety-00000009", 900)], rule, NOW).size).toBe(0);
    expect(safetyPastKeepRule([], rule, NOW).size).toBe(0);
  });

  it("keep 1 keeps only the newest", () => {
    const snaps = [1, 2, 3].map((d) => snap(`ip-safety-0000000${d}`, d));
    expect([...safetyPastKeepRule(snaps, { keep: 1, maxAgeDays: 30 }, NOW)].sort()).toEqual([
      "ip-safety-00000002",
      "ip-safety-00000003",
    ]);
  });

  it("equal timestamps: the later one in the list counts as newer", () => {
    const snaps = [
      snap("ip-safety-aaaaaaaa", 1),
      snap("ip-safety-bbbbbbbb", 1),
      snap("ip-safety-cccccccc", 1),
      snap("ip-safety-dddddddd", 1),
    ];
    expect([...safetyPastKeepRule(snaps, rule, NOW)]).toEqual(["ip-safety-aaaaaaaa"]);
  });
});

describe("listVmSnapshots serves the safety fields", () => {
  const services = (h: ReturnType<typeof makeHarness>, rule?: KeepRule) => ({
    inventory: createInventoryService(h.hv, { clock: () => NOW }),
    clock: () => NOW,
    hypervisor: h.hv,
    ...(rule ? { safetyKeepRule: rule } : {}),
  });

  it("marks safety, reads the plan id and flags past-the-rule", async () => {
    const h = makeHarness();
    h.hv.addSnapshot(101, "before-upgrade", false, { takenAt: daysAgo(90) });
    for (const d of [1, 2, 3, 4]) {
      h.hv.addSnapshot(101, `ip-safety-0000000${d}`, false, {
        takenAt: daysAgo(d),
        description: d === 1 ? safetySnapshotDescription(PLAN) : "",
      });
    }
    const out = await listVmSnapshots(services(h), 101);
    const by = new Map(out.snapshots.map((s) => [s.name, s]));
    expect(out.snapshots.map((s) => s.name)).toEqual([
      "ip-safety-00000001",
      "ip-safety-00000002",
      "ip-safety-00000003",
      "ip-safety-00000004",
      "before-upgrade",
    ]);
    expect(by.get("before-upgrade")).toMatchObject({
      safety: false,
      planId: null,
      pastKeepRule: false,
    });
    expect(by.get("ip-safety-00000001")).toMatchObject({
      safety: true,
      planId: PLAN,
      pastKeepRule: false,
    });
    expect(by.get("ip-safety-00000002")).toMatchObject({
      safety: true,
      planId: null,
      pastKeepRule: false,
    });
    expect(by.get("ip-safety-00000004")).toMatchObject({ safety: true, pastKeepRule: true });
  });

  it("uses the configured rule", async () => {
    const h = makeHarness();
    for (const d of [1, 2, 3])
      h.hv.addSnapshot(101, `ip-safety-0000000${d}`, false, { takenAt: daysAgo(d) });
    const out = await listVmSnapshots(services(h, { keep: 1, maxAgeDays: 30 }), 101);
    expect(out.snapshots.filter((s) => s.pastKeepRule).map((s) => s.name)).toEqual([
      "ip-safety-00000002",
      "ip-safety-00000003",
    ]);
  });
});
