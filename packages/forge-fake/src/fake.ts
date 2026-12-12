import {
  type ForgeCommit,
  type ForgeHistoryPort,
  type ForgePullRequest,
  ForgeRateLimitedError,
  type ForgeSearchOptions,
  PortError,
} from "@infra-plane/core";
import { DEMO_COMMITS, DEMO_PULL_REQUESTS } from "./demo.js";

export interface FakeForgeOptions {
  readonly commits?: readonly ForgeCommit[];
  readonly pullRequests?: readonly ForgePullRequest[];
}

export interface FakeForge extends ForgeHistoryPort {
  /** Replaces a pull request, for example to move its head or updated time. */
  putPullRequest(pr: ForgePullRequest): void;
  /** true: every call throws Unreachable. */
  setDown(down: boolean): void;
  /** true: every call throws a rate-limited error. */
  setRateLimited(limited: boolean): void;
  /** true: every call hangs past any deadline. A number sets the delay in ms. */
  setSlow(slow: boolean | number): void;
  readonly calls: {
    searchCommits: number;
    searchPullRequests: number;
    getCommit: number;
    getPullRequest: number;
  };
}

// Small words match almost any commit message, so a question about something else (the demo walk
// asks about a coffee machine) would find history. Like a real forge's search, ignore them.
const STOP = new Set([
  "the",
  "and",
  "are",
  "was",
  "for",
  "has",
  "with",
  "that",
  "its",
  "why",
  "how",
  "what",
  "who",
  "when",
  "where",
  "this",
  "these",
  "those",
  "like",
  "from",
  "does",
  "did",
  "say",
  "says",
  "which",
  "there",
  "their",
  "them",
  "you",
  "your",
  "can",
  "will",
]);
const wordsOf = (s: string): string[] =>
  (s.toLowerCase().match(/[\p{L}\p{N}-]+/gu) ?? []).filter((w) => w.length >= 3 && !STOP.has(w));

const rank = <T>(items: readonly T[], query: string, text: (t: T) => string): T[] => {
  const q = new Set(wordsOf(query));
  const scored = items
    .map((item, i) => {
      const pool = new Set(wordsOf(text(item)));
      let score = 0;
      for (const w of q) if (pool.has(w)) score++;
      return { item, score, i };
    })
    .filter((s) => s.score > 0);
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  return scored.map((s) => s.item);
};

/** The demo adapter: demo commits and pull requests by default (spec 070 D2, FR-003). */
export const createFakeForge = (options: FakeForgeOptions = {}): FakeForge => {
  const commits = [...(options.commits ?? DEMO_COMMITS)];
  const prs = new Map<string, ForgePullRequest>();
  for (const pr of options.pullRequests ?? DEMO_PULL_REQUESTS)
    prs.set(`${pr.repo}#${pr.number}`, pr);
  let isDown = false;
  let limited = false;
  let slowMs: number | null = null;
  const calls = { searchCommits: 0, searchPullRequests: 0, getCommit: 0, getPullRequest: 0 };

  const gate = async (): Promise<void> => {
    if (isDown) throw new PortError("Unreachable", "forge is down");
    if (limited) throw new ForgeRateLimitedError("forge rate limit reached", 60);
    if (slowMs !== null) {
      await new Promise<void>((r) => {
        const t = setTimeout(r, slowMs ?? 0);
        t.unref();
      });
    }
  };
  const inRepos = (repo: string, o: ForgeSearchOptions) => o.repos.includes(repo);

  return {
    calls,
    async searchCommits(query, o, _deadline) {
      calls.searchCommits++;
      await gate();
      const pool = commits.filter((c) => inRepos(c.repo, o));
      return rank(pool, query, (c) => `${c.message} ${c.paths.join(" ")}`).slice(0, o.limit);
    },
    async searchPullRequests(query, o, _deadline) {
      calls.searchPullRequests++;
      await gate();
      const pool = [...prs.values()].filter((p) => inRepos(p.repo, o));
      return rank(pool, query, (p) => `${p.title} ${p.body} ${p.paths.join(" ")}`).slice(
        0,
        o.limit,
      );
    },
    async getCommit(repo, sha, _deadline) {
      calls.getCommit++;
      await gate();
      return commits.find((c) => c.repo === repo && c.sha === sha) ?? null;
    },
    async getPullRequest(repo, number, _deadline) {
      calls.getPullRequest++;
      await gate();
      return prs.get(`${repo}#${number}`) ?? null;
    },
    putPullRequest(pr) {
      prs.set(`${pr.repo}#${pr.number}`, pr);
    },
    setDown(down) {
      isDown = down;
    },
    setRateLimited(l) {
      limited = l;
    },
    setSlow(slow) {
      slowMs = slow === false ? null : slow === true ? 60_000 : slow;
    },
  };
};
