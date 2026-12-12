// T008: dedupe and grouping rules, including folding down checks (spec 059, research R4).
import { describe, expect, it } from "vitest";
import {
  checkGroupKey,
  checkSeverity,
  type DownCheck,
  foldChecks,
  groupKeyOf,
  groupSeverityOf,
  maxSeverity,
  openGroupByKey,
} from "../src/app/alerts/grouping.js";
import type { AlertGroupRecord } from "../src/app/alerts/types.js";

const group = (over: Partial<AlertGroupRecord> = {}): AlertGroupRecord => ({
  id: "g1",
  version: 1,
  createdAt: new Date("2026-12-11T10:00:00Z"),
  key: "vm:101",
  entity: "vm:101",
  state: "open",
  severity: "warning",
  memberAlerts: [],
  memberChecks: [],
  openedAt: "2026-12-11T10:00:00.000Z",
  closedAt: null,
  lastNotifiedAt: null,
  notifiedSeverity: null,
  ...over,
});

const check = (id: string, entity: string | null, source = "gatus"): DownCheck => ({
  id: `${source}:${id}`,
  source,
  name: id,
  entity,
});

describe("group keys and severity", () => {
  it("keys by entity, or sender/name when unplaced", () => {
    expect(groupKeyOf("vm:101", "uptime", "disk")).toBe("vm:101");
    expect(groupKeyOf(null, "uptime", "disk")).toBe("uptime/disk");
  });

  it("takes the highest severity of members; down checks are critical, detector checks warning", () => {
    expect(maxSeverity([])).toBeNull();
    expect(maxSeverity(["info", "warning"])).toBe("warning");
    expect(checkSeverity({ source: "gatus" })).toBe("critical");
    expect(checkSeverity({ source: "detectors" })).toBe("warning");
    expect(groupSeverityOf([{ severity: "info" }], [])).toBe("info");
    expect(groupSeverityOf([{ severity: "info" }], [check("a", "vm:101")])).toBe("critical");
    expect(groupSeverityOf([], [])).toBeNull();
  });

  it("finds only an open group by key", () => {
    const groups = [group({ id: "old", state: "closed" }), group({ id: "g2", key: "x/y" })];
    expect(openGroupByKey(groups, "vm:101")).toBeNull();
    expect(openGroupByKey(groups, "x/y")?.id).toBe("g2");
  });
});

describe("foldChecks", () => {
  it("adds a down check on an entity with an open group", () => {
    const fold = foldChecks([group()], [check("a", "vm:101")]);
    expect(fold.members.get("g1")).toEqual(["gatus:a"]);
    expect(fold.toOpen).toEqual([]);
  });

  it("does not open a group for a down monitor check alone", () => {
    const fold = foldChecks([group()], [check("a", "vm:202"), check("b", null)]);
    expect(fold.members.size).toBe(0);
    expect(fold.toOpen).toEqual([]);
  });

  it("asks to open a group for a down detector check with no group", () => {
    const d = check("backup", "vm:105", "detectors");
    const noEntity = check("cron", null, "detectors");
    const fold = foldChecks([group()], [d, noEntity]);
    expect(fold.toOpen).toEqual([d, noEntity]);
    expect(checkGroupKey(noEntity)).toBe("detectors/cron");
  });

  it("a detector check joins an open group on its key instead of opening another", () => {
    const d = check("cron", null, "detectors");
    const g = group({ id: "g9", key: "detectors/cron", entity: null });
    const fold = foldChecks([g], [d]);
    expect(fold.members.get("g9")).toEqual(["detectors:cron"]);
    expect(fold.toOpen).toEqual([]);
  });

  it("drops a member check that is no longer down", () => {
    const fold = foldChecks([group({ memberChecks: ["gatus:a"] })], []);
    expect(fold.members.get("g1")).toEqual([]);
  });

  it("reports nothing when members are unchanged, and ignores closed groups", () => {
    const g = group({ memberChecks: ["gatus:a"] });
    expect(foldChecks([g], [check("a", "vm:101")]).members.size).toBe(0);
    expect(foldChecks([group({ state: "closed" })], [check("a", "vm:101")]).members.size).toBe(0);
  });

  it("keeps a VM and a stack on it as separate groups (exact entity match)", () => {
    const vm = group({ id: "gv", key: "vm:105", entity: "vm:105" });
    const stack = group({ id: "gs", key: "stack:h/s", entity: "stack:h/s" });
    const fold = foldChecks([vm, stack], [check("a", "stack:h/s")]);
    expect([...fold.members.keys()]).toEqual(["gs"]);
  });
});
