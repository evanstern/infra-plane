// Spec 060 T015/T016: the pure helpers of the storage pages and the tree's Shares group.
import { describe, expect, it } from "vitest";
import type { Inventory } from "../app/lib/api";
import {
  bytesText,
  canRemount,
  filterSubjects,
  forecastText,
  mountPill,
  parseShareKey,
  percentText,
  shareAddress,
  shareKeyAddress,
  sortSubjects,
  subjectView,
  usageText,
} from "../app/lib/storage";
import { buildEstateTree, topFlag } from "../app/lib/tree";
import { forecast, report, share } from "./storage-fixtures";

const empty: Inventory = { nodes: [], vms: [], confirmedAt: null, stale: false };

describe("storage helpers", () => {
  it("addresses a share by instance and name, encoded", () => {
    expect(shareAddress("nas-a", "media")).toBe("/estate/shares/nas-a/media");
    expect(shareAddress("nas a", "x/y")).toBe("/estate/shares/nas%20a/x%2Fy");
    expect(shareKeyAddress("share:nas-a/media")).toBe("/estate/shares/nas-a/media");
    expect(shareKeyAddress("vm:101")).toBeNull();
    expect(parseShareKey("share:nas-a/a/b")).toEqual({ instance: "nas-a", share: "a/b" });
  });

  it("writes sizes in decimal units and uses in words", () => {
    expect(bytesText(null)).toBe("-");
    expect(bytesText(1_500_000_000_000)).toBe("1.5 TB");
    expect(bytesText(30_000_000_000)).toBe("30 GB");
    expect(percentText(1, 4)).toBe("25%");
    expect(percentText(1, null)).toBe("-");
    expect(usageText(30_000_000_000, null)).toBe("30 GB");
    expect(usageText(1_000_000_000, 2_000_000_000)).toBe("1 GB of 2 GB (50%)");
  });

  it("pills a mount in the Check family with its own word", () => {
    expect(mountPill("ok")).toEqual({ family: "Check", state: "up" });
    expect(mountPill("stale")).toEqual({ family: "Check", state: "down", detail: "stale" });
    expect(mountPill("unreachable")).toEqual({
      family: "Check",
      state: "silent",
      detail: "unreachable",
    });
  });

  it("offers Remount for stale, missing and read-only mounts only", () => {
    expect(canRemount({ state: "stale" })).toBe(true);
    expect(canRemount({ state: "missing" })).toBe(true);
    expect(canRemount({ state: "read-only" })).toBe(true);
    expect(canRemount({ state: "ok" })).toBe(false);
    expect(canRemount({ state: "unreachable" })).toBe(false);
  });

  it("says why there is no fill date", () => {
    expect(forecastText(forecast({ state: "unknown", fillDate: null, spanDays: 3.4 }))).toBe(
      "Not enough history yet (3 days)",
    );
    expect(forecastText(forecast({ state: "ok", fillDate: null }))).toContain("No fill date");
    expect(forecastText(forecast())).toContain("2026-12-21");
    expect(forecastText(forecast({ state: "full" }))).toContain("Full");
  });

  it("sorts full first, then filling by date, and filters by instance and state", () => {
    const rows = report().subjects.map(subjectView);
    expect(sortSubjects(rows).map((r) => r.capacity)).toEqual(["full", "filling", "unknown", "ok"]);
    expect(filterSubjects(rows, { instance: "nas-b" }).map((r) => r.name)).toEqual([
      "nas-b/scratch",
    ]);
    expect(filterSubjects(rows, { state: "full" }).map((r) => r.type)).toEqual(["volume"]);
    expect(rows.find((r) => r.type === "vm-disk")?.href).toBe("/estate/vms/9001");
    expect(rows.find((r) => r.type === "volume")?.href).toBeNull();
  });
});

describe("estate tree: Shares group", () => {
  const a = share();
  const b = share({ key: "share:nas-a/data", name: "data", capacity: "ok", mounts: [] });
  const c = share({
    key: "share:nas-b/backups",
    instance: "nas-b",
    name: "backups",
    capacity: "ok",
    mounts: [],
  });

  it("has no group without shares", () => {
    expect(buildEstateTree(empty, []).children).toEqual([]);
  });

  it("lists the shares of one instance under its instance row (Shares > instance > share)", () => {
    const tree = buildEstateTree(empty, [], undefined, [], { entries: [], rows: [] }, [a, b]);
    const group = tree.children.find((n) => n.name === "Shares");
    expect(group?.kind).toBe("group");
    expect(group?.to).toBe("/estate/shares");
    expect(group?.children.map((n) => [n.kind, n.name, n.to])).toEqual([
      ["group", "nas-a", "/estate/shares/nas-a"],
    ]);
    expect(group?.children[0]?.children.map((n) => [n.kind, n.name, n.to])).toEqual([
      ["share", "media", "/estate/shares/nas-a/media"],
      ["share", "data", "/estate/shares/nas-a/data"],
    ]);
  });

  it("groups by instance when there is more than one, and the worst flag rises", () => {
    const tree = buildEstateTree(empty, [], undefined, [], { entries: [], rows: [] }, [a, b, c]);
    const group = tree.children.find((n) => n.name === "Shares");
    expect(group?.children.map((n) => [n.kind, n.name])).toEqual([
      ["group", "nas-a"],
      ["group", "nas-b"],
    ]);
    // A stale mount is a Check down (solid, danger); it outranks the share's Capacity filling.
    const media = group?.children[0]?.children[0];
    expect(media?.flag).toMatchObject({ family: "Check", state: "down", detail: "stale" });
    expect(group?.flag).toEqual(media?.flag);
    expect(tree.flag).toEqual(media?.flag);
    const ids = JSON.stringify(tree).match(/"id":"[^"]+"/g) ?? [];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("flags filling and full storage, never ok or unknown", () => {
    expect(topFlag([{ family: "Capacity", state: "filling" }])?.state).toBe("filling");
    expect(topFlag([{ family: "Capacity", state: "full" }])?.state).toBe("full");
    expect(topFlag([{ family: "Capacity", state: "ok" }])).toBeNull();
    expect(topFlag([{ family: "Capacity", state: "unknown" }])).toBeNull();
    const ok = share({ capacity: "ok", mounts: [] });
    const tree = buildEstateTree(empty, [], undefined, [], { entries: [], rows: [] }, [ok]);
    expect(tree.flag).toBeNull();
  });
});
