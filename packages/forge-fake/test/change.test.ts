import { describe, expect, it } from "vitest";
import { createFakeForgeChange } from "../src/index.js";

const soon = () => new Date(Date.now() + 2000);
const req = {
  repo: "example/infra",
  base: "main",
  branch: "infra-plane/runbook-a",
  title: "Update the runbook",
  body: "Body",
  files: [{ path: "docs/runbook.md", content: "new\n" }],
};

describe("forge-fake change side", () => {
  it("opens a draft pull request by default and numbers them per repository", async () => {
    const f = createFakeForgeChange();
    const a = await f.openPullRequest(req, soon());
    const b = await f.openPullRequest(
      { ...req, branch: "infra-plane/runbook-b", draft: false },
      soon(),
    );
    expect(a).toEqual({ number: 1, url: "https://forge.example.internal/example/infra/pull/1" });
    expect(b.number).toBe(2);
    expect(f.pullRequests().map((p) => p.draft)).toEqual([true, false]);
  });

  it("reads a file from the default branch and from a new branch, null when absent", async () => {
    const f = createFakeForgeChange({
      files: [{ repo: "example/infra", path: "docs/runbook.md", content: "old\n" }],
    });
    expect(
      await f.readFile({ repo: "example/infra", ref: "main", path: "docs/runbook.md" }, soon()),
    ).toBe("old\n");
    await f.openPullRequest(req, soon());
    expect(
      await f.readFile({ repo: "example/infra", ref: req.branch, path: "docs/runbook.md" }, soon()),
    ).toBe("new\n");
    expect(
      await f.readFile({ repo: "example/infra", ref: "main", path: "docs/none.md" }, soon()),
    ).toBeNull();
  });

  it("refuses a taken branch (Exists), an unknown repository or base (NotFound), and down", async () => {
    const f = createFakeForgeChange({ repos: ["example/infra"] });
    await f.openPullRequest(req, soon());
    await expect(f.openPullRequest(req, soon())).rejects.toMatchObject({ code: "Exists" });
    await expect(
      f.openPullRequest({ ...req, repo: "example/other" }, soon()),
    ).rejects.toMatchObject({
      code: "NotFound",
    });
    await expect(
      f.openPullRequest({ ...req, base: "nope", branch: "x" }, soon()),
    ).rejects.toMatchObject({
      code: "NotFound",
    });
    f.setDown(true);
    await expect(
      f.readFile({ repo: "example/infra", ref: "main", path: "a" }, soon()),
    ).rejects.toMatchObject({
      code: "Unreachable",
    });
  });
});
