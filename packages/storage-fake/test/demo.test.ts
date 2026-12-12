import { describe, expect, it } from "vitest";
import { createDemoStorage, demoCapacityHistory } from "../src/index.js";

const now = new Date("2026-12-12T12:00:00.000Z");
const far = () => new Date(Date.now() + 5000);

describe("demo storage", () => {
  it("has two instances and five shares, with keys unique by instance", async () => {
    const demo = createDemoStorage();
    expect(demo.instances.map((i) => i.instance)).toEqual(["nas-a", "nas-b"]);
    const keys: string[] = [];
    for (const i of demo.instances)
      for (const s of await i.listShares(far())) keys.push(`share:${i.instance}/${s.name}`);
    expect(keys).toHaveLength(5);
    expect(new Set(keys).size).toBe(5);
  });

  it("seeds 60 days of samples for every share and volume, one share filling in about 40 days", async () => {
    const demo = createDemoStorage();
    const history = demoCapacityHistory({ now });
    const subjects = new Set(history.map((h) => h.subject));
    for (const i of demo.instances) {
      for (const s of await i.listShares(far()))
        expect(subjects).toContain(`share:${i.instance}/${s.name}`);
      for (const v of await i.listVolumes(far()))
        expect(subjects).toContain(`volume:${i.instance}/${v.id}`);
    }
    const media = history.filter((h) => h.subject === "share:nas-a/media");
    const first = media[0];
    const last = media[media.length - 1];
    expect(first && last).toBeTruthy();
    if (!first || !last) return;
    const spanDays = (last.at.getTime() - first.at.getTime()) / 86_400_000;
    expect(spanDays).toBeGreaterThan(58);
    expect(spanDays).toBeLessThanOrEqual(60);
    const perDay = (last.usedBytes - first.usedBytes) / spanDays;
    const daysToFill = (last.totalBytes - last.usedBytes) / perDay;
    expect(daysToFill).toBeGreaterThan(35);
    expect(daysToFill).toBeLessThan(45);
    expect(last.at.getTime()).toBeLessThanOrEqual(now.getTime());
  });

  it("uses placeholders only", () => {
    const text = JSON.stringify(demoCapacityHistory({ now }).slice(0, 5));
    expect(text).not.toMatch(/vm-1\d\d/);
  });
});
