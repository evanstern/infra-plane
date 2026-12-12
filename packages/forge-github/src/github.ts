// GitHub adapter for the forge-history port (specs/070-ask-the-history, D2). Reads the REST API
// with a read-only token: `search/commits`, `search/issues` (type:pr), `repos/{o}/{r}/commits/{sha}`,
// `repos/{o}/{r}/pulls/{n}` and its files. The base URL is configurable, so a GitHub Enterprise
// host works. Every call is bounded by the caller's deadline through an AbortSignal. A rate-limit
// reply (429, or 403 with an exhausted quota) is a `ForgeRateLimitedError`. The token is never
// logged, returned or put in an error message.
import {
  FORGE_PATHS_MAX,
  type ForgeCommit,
  type ForgeHistoryPort,
  type ForgePullRequest,
  ForgeRateLimitedError,
  type ForgeSearchOptions,
  PortError,
} from "@infra-plane/core";
import { z } from "zod";

export const GITHUB_API_URL = "https://api.github.com";

export interface GithubForgeOptions {
  /** API root. Default the public API; a GitHub Enterprise host is `https://<host>/api/v3`. */
  readonly baseUrl?: string;
  /** Read-only token. Never logged or returned. */
  readonly token?: string | undefined;
  /** Test seam: replaces the global fetch. */
  readonly fetch?: typeof fetch;
  readonly clock?: () => number;
}

const user = z.object({ login: z.string() }).nullable().optional();
const commitBody = z.object({
  sha: z.string(),
  html_url: z.string().nullish(),
  commit: z.object({
    message: z.string(),
    author: z.object({ date: z.string().nullish() }).nullish(),
    committer: z.object({ date: z.string().nullish() }).nullish(),
  }),
  author: user,
  repository: z.object({ full_name: z.string() }).optional(),
  files: z.array(z.object({ filename: z.string() })).optional(),
});
const commitSearch = z.object({ items: z.array(commitBody) });

const labels = z.array(z.object({ name: z.string() })).optional();
const issueItem = z.object({
  number: z.number(),
  title: z.string(),
  body: z.string().nullish(),
  state: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  html_url: z.string().nullish(),
  user,
  labels,
  repository_url: z.string().optional(),
  pull_request: z.object({ merged_at: z.string().nullish() }).optional(),
});
const issueSearch = z.object({ items: z.array(issueItem) });

const pullBody = z.object({
  number: z.number(),
  title: z.string(),
  body: z.string().nullish(),
  state: z.string(),
  merged: z.boolean().optional(),
  merged_at: z.string().nullish(),
  merge_commit_sha: z.string().nullish(),
  created_at: z.string(),
  updated_at: z.string(),
  html_url: z.string().nullish(),
  user,
  labels,
  head: z.object({ sha: z.string() }),
});
const pullFiles = z.array(z.object({ filename: z.string() }));

const date = (s: string | null | undefined): Date => (s ? new Date(s) : new Date(0));
const invalid = (what: string, cause?: unknown) =>
  new PortError("Invalid", `github returned an unexpected ${what}`, { cause });

const pullState = (
  state: string,
  mergedAt: string | null | undefined,
): ForgePullRequest["state"] => (mergedAt ? "merged" : state === "open" ? "open" : "closed");

export const createGithubForge = (options: GithubForgeOptions = {}): ForgeHistoryPort => {
  const base = (options.baseUrl ?? GITHUB_API_URL).replace(/\/+$/, "");
  const doFetch = options.fetch ?? fetch;
  const clock = options.clock ?? Date.now;

  const rateLimited = (res: Response, text: string): boolean => {
    if (res.status === 429) return true;
    if (res.status !== 403) return false;
    return res.headers.get("x-ratelimit-remaining") === "0" || /rate limit/i.test(text);
  };

  /** One GET inside the deadline. A 404 is null. */
  const get = async (path: string, deadline: Date): Promise<unknown | null> => {
    const ms = deadline.getTime() - clock();
    if (ms <= 0) throw new PortError("Unreachable", "github call past its deadline");
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method: "GET",
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "infra-plane",
          ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        },
        signal: AbortSignal.timeout(ms),
      });
    } catch (cause) {
      throw new PortError("Unreachable", "github is unreachable", { cause });
    }
    if (res.status === 404) return null;
    let text = "";
    try {
      text = await res.text();
    } catch (cause) {
      throw new PortError("Unreachable", "github reply was cut off", { cause });
    }
    if (rateLimited(res, text)) {
      const retry = Number(res.headers.get("retry-after"));
      throw new ForgeRateLimitedError(
        "github rate limit reached",
        Number.isFinite(retry) && retry > 0 ? retry : null,
      );
    }
    if (res.status === 401 || res.status === 403) {
      throw new PortError("Forbidden", `github refused the token (status ${res.status})`);
    }
    if (!res.ok) throw new PortError("Unreachable", `github answered status ${res.status}`);
    try {
      return JSON.parse(text);
    } catch (cause) {
      throw invalid("body", cause);
    }
  };

  const parse = <T>(schema: z.ZodType<T>, value: unknown, what: string): T => {
    const r = schema.safeParse(value);
    if (!r.success) throw invalid(what, r.error);
    return r.data;
  };

  const repoQualifiers = (repos: readonly string[]) => repos.map((r) => `repo:${r}`).join(" ");
  const search = (path: string, q: string, limit: number) =>
    `${path}?q=${encodeURIComponent(q)}&per_page=${Math.max(1, Math.min(limit, 100))}`;

  const toCommit = (c: z.infer<typeof commitBody>, repo: string): ForgeCommit => ({
    repo,
    sha: c.sha,
    message: c.commit.message,
    committedAt: date(c.commit.committer?.date ?? c.commit.author?.date),
    author: c.author?.login ?? null,
    paths: (c.files ?? []).slice(0, FORGE_PATHS_MAX).map((f) => f.filename),
    url: c.html_url ?? null,
  });

  const repoOfUrl = (u: string | undefined): string | null =>
    /\/repos\/([^/]+\/[^/]+)$/.exec(u ?? "")?.[1] ?? null;

  return {
    async searchCommits(query, o: ForgeSearchOptions, deadline) {
      if (o.repos.length === 0) return [];
      const body = await get(
        search("/search/commits", `${query} ${repoQualifiers(o.repos)}`, o.limit),
        deadline,
      );
      if (body === null) return [];
      const out: ForgeCommit[] = [];
      for (const c of parse(commitSearch, body, "commit search").items) {
        const repo = c.repository?.full_name;
        if (repo) out.push(toCommit(c, repo));
      }
      return out.slice(0, o.limit);
    },
    async searchPullRequests(query, o: ForgeSearchOptions, deadline) {
      if (o.repos.length === 0) return [];
      const body = await get(
        search("/search/issues", `${query} is:pr ${repoQualifiers(o.repos)}`, o.limit),
        deadline,
      );
      if (body === null) return [];
      const out: ForgePullRequest[] = [];
      for (const i of parse(issueSearch, body, "pull request search").items) {
        const repo = repoOfUrl(i.repository_url);
        if (!repo || !i.pull_request) continue;
        const mergedAt = i.pull_request.merged_at ?? null;
        out.push({
          repo,
          number: i.number,
          title: i.title,
          body: i.body ?? "",
          state: pullState(i.state, mergedAt),
          headSha: "",
          mergeCommitSha: null,
          createdAt: date(i.created_at),
          updatedAt: date(i.updated_at),
          mergedAt: mergedAt ? date(mergedAt) : null,
          author: i.user?.login ?? null,
          labels: (i.labels ?? []).map((l) => l.name),
          paths: [],
          url: i.html_url ?? null,
        });
      }
      return out.slice(0, o.limit);
    },
    async getCommit(repo, sha, deadline) {
      const body = await get(`/repos/${repo}/commits/${encodeURIComponent(sha)}`, deadline);
      if (body === null) return null;
      return toCommit(parse(commitBody, body, "commit"), repo);
    },
    async getPullRequest(repo, number, deadline) {
      const body = await get(`/repos/${repo}/pulls/${number}`, deadline);
      if (body === null) return null;
      const p = parse(pullBody, body, "pull request");
      const filesBody = await get(
        `/repos/${repo}/pulls/${number}/files?per_page=${FORGE_PATHS_MAX}`,
        deadline,
      );
      const files = filesBody === null ? [] : parse(pullFiles, filesBody, "pull request files");
      const mergedAt = p.merged_at ?? null;
      return {
        repo,
        number: p.number,
        title: p.title,
        body: p.body ?? "",
        state: pullState(p.state, mergedAt),
        headSha: p.head.sha,
        mergeCommitSha: p.merge_commit_sha ?? null,
        createdAt: date(p.created_at),
        updatedAt: date(p.updated_at),
        mergedAt: mergedAt ? date(mergedAt) : null,
        author: p.user?.login ?? null,
        labels: (p.labels ?? []).map((l) => l.name),
        paths: files.slice(0, FORGE_PATHS_MAX).map((f) => f.filename),
        url: p.html_url ?? null,
      };
    },
  };
};
