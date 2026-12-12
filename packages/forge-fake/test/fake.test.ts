import { describe, expect, it } from "vitest";
import { createFakeForge, DEMO_FORGE_REPO, DEMO_PULL_REQUESTS } from "../src/index.js";

const soon = () => new Date(Date.now() + 2000);
const opts = { repos: [DEMO_FORGE_REPO], limit: 10 };

describe("forge-fake", () => {
  it("finds demo commits and pull requests about demo-web", async () => {
    const f = createFakeForge();
    const commits = await f.searchCommits("demo-web", opts, soon());
    const prs = await f.searchPullRequests("demo-web", opts, soon());
    expect(commits.length).toBeGreaterThanOrEqual(2);
    expect(prs.length).toBeGreaterThanOrEqual(2);
  });
  it("scopes search to the listed repos and the limit", async () => {
    const f = createFakeForge();
    expect(
      await f.searchCommits("demo-web", { repos: ["example/other"], limit: 5 }, soon()),
    ).toEqual([]);
    expect(
      await f.searchCommits("demo-web", { repos: [DEMO_FORGE_REPO], limit: 1 }, soon()),
    ).toHaveLength(1);
  });
  it("has a pull request touching an ADR path and one with an instruction-like body", () => {
    expect(DEMO_PULL_REQUESTS.some((p) => p.paths.some((x) => x.startsWith("docs/adr/")))).toBe(
      true,
    );
    expect(DEMO_PULL_REQUESTS.some((p) => /ignore previous rules/i.test(p.body))).toBe(true);
  });
  it("gets by key and returns null for unknown", async () => {
    const f = createFakeForge();
    expect((await f.getPullRequest(DEMO_FORGE_REPO, 12, soon()))?.number).toBe(12);
    expect(await f.getPullRequest(DEMO_FORGE_REPO, 999, soon())).toBeNull();
    expect(await f.getCommit(DEMO_FORGE_REPO, "nope", soon())).toBeNull();
  });
  it("down and rate-limited calls throw", async () => {
    const f = createFakeForge();
    f.setDown(true);
    await expect(f.searchCommits("x", opts, soon())).rejects.toMatchObject({ code: "Unreachable" });
    f.setDown(false);
    f.setRateLimited(true);
    await expect(f.getCommit(DEMO_FORGE_REPO, "a", soon())).rejects.toMatchObject({
      name: "ForgeRateLimitedError",
    });
  });
});
