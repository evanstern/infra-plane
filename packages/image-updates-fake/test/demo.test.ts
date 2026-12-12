import { describe, expect, it } from "vitest";
import { createDemoImageSource, DEMO_FINDINGS } from "../src/index.js";

const soon = () => new Date(Date.now() + 5000);

describe("demo image source (SC-001)", () => {
  it("shows one major, one minor with an existing pull request and one patch with notes", async () => {
    const r = await createDemoImageSource().listFindings(soon());
    expect(r.findings.map((f) => f.updateType).sort()).toEqual(["major", "minor", "patch"]);
    const minor = r.findings.find((f) => f.updateType === "minor");
    expect(minor?.proposal).toMatchObject({ kind: "pull-request", state: "open" });
    const major = r.findings.find((f) => f.updateType === "major");
    expect(major?.proposal).toBeNull();
    expect(major?.uses.length).toBeGreaterThan(0);
    const patch = r.findings.find((f) => f.updateType === "patch");
    expect(patch?.notes.text).toBeTruthy();
    expect(patch?.notes.url).toBeTruthy();
    expect(DEMO_FINDINGS).toHaveLength(3);
  });

  it("fails one read on request and then recovers", async () => {
    const s = createDemoImageSource();
    s.failReads("rate-limited");
    await expect(s.listFindings(soon())).rejects.toMatchObject({ name: "ImageRateLimitedError" });
    await expect(s.listFindings(soon())).resolves.toBeTruthy();
    s.failReads("forbidden", true);
    await expect(s.listFindings(soon())).rejects.toMatchObject({ code: "Forbidden" });
    await expect(s.listFindings(soon())).rejects.toMatchObject({ code: "Forbidden" });
  });

  it("returns findings that a test replaced", async () => {
    const s = createDemoImageSource();
    s.setFindings([]);
    expect((await s.listFindings(soon())).findings).toEqual([]);
    expect(s.reads()).toBe(1);
  });
});
