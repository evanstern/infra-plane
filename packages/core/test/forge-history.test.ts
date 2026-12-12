import { describe, expect, it } from "vitest";
import { PortError } from "../src/ports/errors.js";
import {
  FORGE_PATHS_MAX,
  ForgeRateLimitedError,
  forgeCommitSchema,
  forgePullRequestSchema,
  forgeRepoSchema,
  isForgeRateLimited,
} from "../src/ports/forge-history.js";

const commit = {
  repo: "example/infra",
  sha: "abc123",
  message: "Pin demo-web image",
  committedAt: new Date("2026-01-01T00:00:00Z"),
  author: "example-user",
  paths: ["stacks/demo-web.yaml"],
  url: null,
};
const pr = {
  repo: "example/infra",
  number: 7,
  title: "Pin demo-web",
  body: "",
  state: "merged" as const,
  headSha: "def456",
  mergeCommitSha: "abc123",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-02T00:00:00Z"),
  mergedAt: new Date("2026-01-02T00:00:00Z"),
  author: null,
  labels: [],
  paths: [],
  url: null,
};

describe("forge-history schemas", () => {
  it("accepts a commit and a pull request", () => {
    expect(forgeCommitSchema.parse(commit)).toEqual(commit);
    expect(forgePullRequestSchema.parse(pr)).toEqual(pr);
  });
  it("caps changed paths", () => {
    const paths = Array.from({ length: FORGE_PATHS_MAX + 1 }, (_, i) => `f${i}`);
    expect(forgeCommitSchema.safeParse({ ...commit, paths }).success).toBe(false);
    expect(forgePullRequestSchema.safeParse({ ...pr, paths }).success).toBe(false);
  });
  it("rejects a malformed repo, number and state", () => {
    expect(forgeRepoSchema.safeParse("no-slash").success).toBe(false);
    expect(forgeRepoSchema.safeParse("a/b/c").success).toBe(false);
    expect(forgePullRequestSchema.safeParse({ ...pr, number: 0 }).success).toBe(false);
    expect(forgePullRequestSchema.safeParse({ ...pr, state: "draft" }).success).toBe(false);
  });
});

describe("ForgeRateLimitedError", () => {
  it("is a PortError the source maps to a failed turn", () => {
    const e = new ForgeRateLimitedError("limited", 30);
    expect(e).toBeInstanceOf(PortError);
    expect(e.code).toBe("Unreachable");
    expect(e.retryAfterSec).toBe(30);
    expect(isForgeRateLimited(e)).toBe(true);
    expect(isForgeRateLimited(new PortError("Unreachable", "x"))).toBe(false);
  });
});
