// In-test ForgeHistoryPort. Core tests cannot import the forge-fake package.
import { PortError } from "../../src/ports/errors.js";
import {
  type ForgeCommit,
  type ForgeHistoryPort,
  type ForgePullRequest,
  ForgeRateLimitedError,
} from "../../src/ports/forge-history.js";

export interface StubForge extends ForgeHistoryPort {
  readonly calls: { searchCommits: number; searchPullRequests: number; get: number };
  commits: ForgeCommit[];
  prs: ForgePullRequest[];
  fail: "none" | "rate-limit" | "down";
}

export const REPO = "example/infra";

export const commit = (over: Partial<ForgeCommit> = {}): ForgeCommit => ({
  repo: REPO,
  sha: "abc123",
  message: "Pin demo-web image\n\nA floating tag broke demo-web.",
  committedAt: new Date("2026-03-02T09:30:00Z"),
  author: "example-user",
  paths: ["stacks/demo-web.yaml"],
  url: `https://example.internal/${REPO}/commit/abc123`,
  ...over,
});

export const pr = (over: Partial<ForgePullRequest> = {}): ForgePullRequest => ({
  repo: REPO,
  number: 7,
  title: "Pin demo-web",
  body: "Pins the image.",
  state: "merged",
  headSha: "head1",
  mergeCommitSha: "abc123",
  createdAt: new Date("2026-03-01T10:00:00Z"),
  updatedAt: new Date("2026-03-02T09:31:00Z"),
  mergedAt: new Date("2026-03-02T09:30:00Z"),
  author: "example-user",
  labels: ["config"],
  paths: ["stacks/demo-web.yaml", "docs/adr/0003-backup-window.md"],
  url: `https://example.internal/${REPO}/pull/7`,
  ...over,
});

export const createStubForge = (seed: {
  commits?: ForgeCommit[];
  prs?: ForgePullRequest[];
}): StubForge => {
  const calls = { searchCommits: 0, searchPullRequests: 0, get: 0 };
  const check = (): void => {
    if (self.fail === "rate-limit") throw new ForgeRateLimitedError("limited", 30);
    if (self.fail === "down") throw new PortError("Unreachable", "down");
  };
  const self: StubForge = {
    calls,
    commits: seed.commits ?? [],
    prs: seed.prs ?? [],
    fail: "none",
    async searchCommits(_q, o) {
      calls.searchCommits++;
      check();
      return self.commits.slice(0, o.limit);
    },
    async searchPullRequests(_q, o) {
      calls.searchPullRequests++;
      check();
      return self.prs.slice(0, o.limit);
    },
    async getCommit(repo, sha) {
      calls.get++;
      check();
      return self.commits.find((c) => c.repo === repo && c.sha === sha) ?? null;
    },
    async getPullRequest(repo, number) {
      calls.get++;
      check();
      return self.prs.find((p) => p.repo === repo && p.number === number) ?? null;
    },
  };
  return self;
};
