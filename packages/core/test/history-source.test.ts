import { describe, expect, it } from "vitest";
import { createHistorySource, HISTORY_BODY_MAX } from "../src/app/history-source.js";
import { commit, createStubForge, pr, REPO } from "./support/stub-forge.js";

const soon = () => new Date(Date.now() + 2000);

describe("history source", () => {
  it("is a document source with exact versions", () => {
    const s = createHistorySource({ forge: createStubForge({}), repos: [REPO] });
    expect(s.name).toBe("history");
    expect(s.capabilities()).toEqual({
      currentVersion: true,
      versionBasis: "exact",
      kind: "document",
    });
  });

  it("fans out to commits and pull requests, interleaved, at most 10, ranks contiguous", async () => {
    const commits = Array.from({ length: 8 }, (_, i) => commit({ sha: `c${i}` }));
    const prs = Array.from({ length: 8 }, (_, i) => pr({ number: i + 1 }));
    const s = createHistorySource({ forge: createStubForge({ commits, prs }), repos: [REPO] });
    const hits = await s.search("demo-web", soon());
    expect(hits).toHaveLength(10);
    expect(hits.map((h) => h.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(hits[0]?.id).toBe(`pr:${REPO}#1`);
    expect(hits[1]?.id).toBe(`commit:${REPO}@c0`);
  });

  it("caches a query for 60 seconds, then asks again", async () => {
    const forge = createStubForge({ commits: [commit()], prs: [pr()] });
    let now = 1_000_000;
    const s = createHistorySource({ forge, repos: [REPO], clock: () => now });
    await s.search("Demo-Web", soon());
    await s.search(" demo-web ", soon());
    expect(forge.calls.searchCommits).toBe(1);
    expect(forge.calls.searchPullRequests).toBe(1);
    now += 59_000;
    await s.search("demo-web", soon());
    expect(forge.calls.searchCommits).toBe(1);
    now += 2_000;
    await s.search("demo-web", soon());
    expect(forge.calls.searchCommits).toBe(2);
  });

  it("throws on a rate-limit or a down forge, and does not cache the failure", async () => {
    const forge = createStubForge({ commits: [commit()] });
    const s = createHistorySource({ forge, repos: [REPO] });
    forge.fail = "rate-limit";
    await expect(s.search("x", soon())).rejects.toMatchObject({ code: "Unreachable" });
    forge.fail = "down";
    await expect(s.search("x", soon())).rejects.toMatchObject({ code: "Unreachable" });
    forge.fail = "none";
    expect(await s.search("x", soon())).toHaveLength(1);
  });

  it("fetches a commit with its paths and sha as version", async () => {
    const s = createHistorySource({
      forge: createStubForge({ commits: [commit()] }),
      repos: [REPO],
    });
    const item = await s.fetch(`commit:${REPO}@abc123`, soon());
    expect(item).toMatchObject({
      id: `commit:${REPO}@abc123`,
      title: "Pin demo-web image",
      kind: "document",
      ref: { locator: `commit:${REPO}@abc123`, version: "abc123" },
    });
    expect(item?.content).toContain("- stacks/demo-web.yaml");
    expect(item?.content).toContain("A floating tag broke demo-web.");
  });

  it("fetches a pull request with state, times, paths and head-at-updated version", async () => {
    const s = createHistorySource({ forge: createStubForge({ prs: [pr()] }), repos: [REPO] });
    const item = await s.fetch(`pr:${REPO}#7`, soon());
    expect(item?.title).toBe("#7 Pin demo-web");
    expect(item?.ref.version).toBe("head1@2026-03-02T09:31:00.000Z");
    expect(item?.content).toContain("State: merged");
    expect(item?.content).toContain("Updated: 2026-03-02T09:31:00.000Z");
    expect(item?.content).toContain("- docs/adr/0003-backup-window.md");
    expect(item?.content).toContain("Pins the image.");
  });

  it("caps a long body and says so", async () => {
    const s = createHistorySource({
      forge: createStubForge({ prs: [pr({ body: "x".repeat(HISTORY_BODY_MAX + 500) })] }),
      repos: [REPO],
    });
    const item = await s.fetch(`pr:${REPO}#7`, soon());
    expect(item?.content).toContain("[truncated");
    expect(item?.content.length).toBeLessThan(HISTORY_BODY_MAX + 600);
  });

  it("returns null for unknown, malformed and unconfigured-repo ids", async () => {
    const forge = createStubForge({ commits: [commit({ repo: "example/other" })], prs: [pr()] });
    const s = createHistorySource({ forge, repos: [REPO] });
    expect(await s.fetch(`pr:${REPO}#99`, soon())).toBeNull();
    expect(await s.fetch("docs:readme", soon())).toBeNull();
    expect(await s.fetch("commit:example/other@abc123", soon())).toBeNull();
    expect(forge.calls.get).toBe(1);
  });

  it("currentVersion: a commit never changes, a pull request moves with a push", async () => {
    const forge = createStubForge({ commits: [commit()], prs: [pr()] });
    const s = createHistorySource({ forge, repos: [REPO] });
    const c = await s.fetch(`commit:${REPO}@abc123`, soon());
    const p = await s.fetch(`pr:${REPO}#7`, soon());
    if (!c || !p) throw new Error("expected items");
    expect(await s.currentVersion(c.ref, soon())).toEqual({ known: true, version: "abc123" });
    expect(await s.currentVersion(p.ref, soon())).toEqual({ known: true, version: p.ref.version });
    forge.prs = [pr({ headSha: "head2", updatedAt: new Date("2026-03-05T00:00:00Z") })];
    expect(await s.currentVersion(p.ref, soon())).toEqual({
      known: true,
      version: "head2@2026-03-05T00:00:00.000Z",
    });
    forge.prs = [];
    expect(await s.currentVersion(p.ref, soon())).toEqual({ known: false, reason: "gone" });
    forge.fail = "rate-limit";
    expect(await s.currentVersion(c.ref, soon())).toEqual({ known: false, reason: "unreachable" });
  });
});
