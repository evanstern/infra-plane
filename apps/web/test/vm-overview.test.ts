// Spec 160, T001: the words of the VM Overview's stack rows and disk line, and the tab flags.

import { describe, expect, it } from "vitest";
import { needsAttention } from "../app/lib/tree";
import type { VmStackRow } from "../app/lib/vm-layout";
import { diskLine, stackMark, stackRowWords, vmTabFlags } from "../app/lib/vm-overview";

const DAY = 86_400_000;
const GiB = 1024 ** 3;
const stack = (over: Partial<VmStackRow> = {}) => ({
  name: "demo-shop",
  host: "docker-example-01",
  workloads: 2,
  running: 2,
  notRunning: 0,
  unhealthy: 0,
  reachable: true,
  flag: null,
  ...over,
});

describe("stackRowWords", () => {
  it("says the running count in words", () => {
    expect(stackRowWords(stack())).toBe("2 of 2 containers running");
    expect(stackRowWords(stack({ workloads: 1, running: 1 }))).toBe("1 of 1 container running");
    expect(stackRowWords(stack({ workloads: 3, running: 2 }))).toBe("2 of 3 containers running");
  });
  it("says so for a stack with no containers or a host that does not answer", () => {
    expect(stackRowWords(stack({ workloads: 0, running: 0 }))).toBe("No containers");
    expect(stackRowWords(stack({ reachable: false }))).toBe("Host not answering");
  });
});

describe("stackMark", () => {
  it("is running, stopped or unknown", () => {
    expect(stackMark(stack())).toEqual({ family: "VM", state: "running" });
    expect(stackMark(stack({ running: 0, notRunning: 2 }))).toEqual({
      family: "VM",
      state: "stopped",
    });
    expect(stackMark(stack({ reachable: false }))).toEqual({ family: "VM", state: "unknown" });
    expect(stackMark(stack({ workloads: 3, running: 2, notRunning: 1 }))).toEqual({
      family: "VM",
      state: "running",
    });
  });
});

describe("diskLine", () => {
  const point = (daysAgo: number, used: number) => ({
    at: new Date(Date.UTC(2026, 11, 16) - daysAgo * DAY).toISOString(),
    usedBytes: used * GiB,
    totalBytes: 64 * GiB,
  });
  it("says used of total and the growth over the history", () => {
    const line = diskLine({ disk: { max: 64 * GiB } }, { points: [point(30, 31), point(0, 38)] });
    expect(line).toEqual({
      text: "38.0 GiB of 64.0 GiB used",
      growth: "grew 7.0 GiB in 30 days",
      chart: true,
    });
  });
  it("counts a sample a few minutes past the 30 day edge as the window's start", () => {
    const edge = point(30, 31);
    edge.at = new Date(Date.parse(edge.at) - 5 * 60_000).toISOString();
    const line = diskLine({ disk: { max: 64 * GiB } }, { points: [edge, point(0, 38)] });
    expect(line?.growth).toBe("grew 7.0 GiB in 30 days");
  });
  it("leaves the growth out for too little history", () => {
    const one = diskLine({ disk: { max: 64 * GiB } }, { points: [point(0, 38)] });
    expect(one?.growth).toBeNull();
    const short = diskLine({ disk: { max: 64 * GiB } }, { points: [point(1, 37), point(0, 38)] });
    expect(short?.growth).toBeNull();
  });
  it("says shrank, and nothing when the disk is unchanged", () => {
    const shrank = diskLine({ disk: { max: 64 * GiB } }, { points: [point(10, 40), point(0, 38)] });
    expect(shrank?.growth).toBe("shrank 2.0 GiB in 10 days");
    const same = diskLine({ disk: { max: 64 * GiB } }, { points: [point(10, 38), point(0, 38)] });
    expect(same?.growth).toBeNull();
  });
  it("prefers the adapter's use, and has no chart without samples", () => {
    const line = diskLine({ disk: { max: 64 * GiB, used: 10 * GiB } }, null);
    expect(line).toEqual({ text: "10.0 GiB of 64.0 GiB used", growth: null, chart: false });
  });
  it("is null when nothing is known of the disk's use", () => {
    expect(diskLine({ disk: { max: 64 * GiB } }, null)).toBeNull();
  });
});

describe("vmTabFlags", () => {
  it("puts a dot on Health for a failing check, and on Backups for a backup flag", () => {
    const flags = vmTabFlags({
      checkStates: ["up", "down"],
      backupFlags: ["proof-stale", "verification-failed"],
    });
    expect(needsAttention(flags.health)).toBe(true);
    expect(needsAttention(flags.backups)).toBe(true);
  });
  it("gives no flag where nothing is wrong", () => {
    const flags = vmTabFlags({ checkStates: ["up"], backupFlags: [] });
    expect(flags.health).toBeUndefined();
    expect(flags.backups).toBeUndefined();
  });
  it("keeps a flag that does not need attention out of the dots", () => {
    // silent and proof-stale resolve to the stale hue: a pill elsewhere, never a dot.
    const flags = vmTabFlags({ checkStates: ["silent"], backupFlags: ["proof-stale"] });
    expect(needsAttention(flags.health)).toBe(false);
    expect(needsAttention(flags.backups)).toBe(false);
  });
});
