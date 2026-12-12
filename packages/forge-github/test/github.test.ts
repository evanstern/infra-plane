import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ForgeRateLimitedError } from "@infra-plane/core";
import { describe, expect, it } from "vitest";
import { createGithubForge } from "../src/index.js";

const fixture = (name: string): string =>
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", name), "utf8");
const soon = () => new Date(Date.now() + 2000);
const opts = { repos: ["example/infra"], limit: 10 };

interface Seen {
  url: string;
  headers: Record<string, string>;
  signal: AbortSignal | null | undefined;
}

/** Serves recorded replies by path; records each request. */
const replay = (
  routes: Record<string, { status?: number; body: string; headers?: Record<string, string> }>,
) => {
  const seen: Seen[] = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    seen.push({ url, headers: init?.headers as Record<string, string>, signal: init?.signal });
    const path = url.replace("https://api.github.example.internal", "");
    const key = Object.keys(routes).find((k) => path.startsWith(k));
    const r = key ? routes[key] : undefined;
    if (!r) return new Response("{}", { status: 404 });
    return new Response(r.body, { status: r.status ?? 200, headers: r.headers ?? {} });
  }) as typeof fetch;
  return { seen, fakeFetch };
};
const make = (routes: Parameters<typeof replay>[0], token?: string) => {
  const r = replay(routes);
  const forge = createGithubForge({
    baseUrl: "https://api.github.example.internal/",
    token,
    fetch: r.fakeFetch,
  });
  return { forge, seen: r.seen };
};

describe("github forge adapter over recorded replies", () => {
  it("searches commits scoped to the repos, with the token header", async () => {
    const { forge, seen } = make(
      { "/search/commits": { body: fixture("search-commits.json") } },
      "tok-1",
    );
    const [c] = await forge.searchCommits("demo-web", opts, soon());
    expect(c).toMatchObject({
      repo: "example/infra",
      sha: "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b",
      author: "example-user",
      paths: [],
    });
    expect(c?.committedAt.toISOString()).toBe("2026-03-02T09:31:00.000Z");
    expect(decodeURIComponent(seen[0]?.url ?? "")).toContain("q=demo-web repo:example/infra");
    expect(seen[0]?.headers.Authorization).toBe("Bearer tok-1");
    expect(seen[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("sends no Authorization header without a token", async () => {
    const { forge, seen } = make({ "/search/commits": { body: fixture("search-commits.json") } });
    await forge.searchCommits("x", opts, soon());
    expect(seen[0]?.headers.Authorization).toBeUndefined();
  });

  it("searches pull requests, skipping plain issues", async () => {
    const { forge, seen } = make({ "/search/issues": { body: fixture("search-issues.json") } });
    const prs = await forge.searchPullRequests("demo-web", opts, soon());
    expect(prs).toHaveLength(1);
    expect(prs[0]).toMatchObject({
      repo: "example/infra",
      number: 11,
      state: "merged",
      body: "",
      headSha: "",
      labels: ["config"],
    });
    expect(decodeURIComponent(seen[0]?.url ?? "")).toContain("is:pr repo:example/infra");
  });

  it("gets a commit with its changed paths", async () => {
    const { forge } = make({ "/repos/example/infra/commits/": { body: fixture("commit.json") } });
    const c = await forge.getCommit("example/infra", "1a2b", soon());
    expect(c).toMatchObject({
      author: null,
      paths: ["stacks/demo-web.yaml", "docs/adr/0003-backup-window.md"],
    });
    expect(c?.message).toContain("floating tag");
  });

  it("gets a pull request with head sha, merge commit and files", async () => {
    const { forge } = make({
      "/repos/example/infra/pulls/11/files": { body: fixture("pull-files.json") },
      "/repos/example/infra/pulls/11": { body: fixture("pull.json") },
    });
    const p = await forge.getPullRequest("example/infra", 11, soon());
    expect(p).toMatchObject({
      number: 11,
      state: "merged",
      headSha: "aa11bb22cc33dd44ee55ff66aa11bb22cc33dd44",
      mergeCommitSha: "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b",
      paths: ["stacks/demo-web.yaml"],
    });
    expect(p?.updatedAt.toISOString()).toBe("2026-03-02T09:31:00.000Z");
  });

  it("returns null for a 404", async () => {
    const { forge } = make({});
    expect(await forge.getCommit("example/infra", "nope", soon())).toBeNull();
    expect(await forge.getPullRequest("example/infra", 99, soon())).toBeNull();
  });

  it("maps 429 and an exhausted-quota 403 to the rate-limited error", async () => {
    const a = make({
      "/search": {
        status: 429,
        body: fixture("rate-limit.json"),
        headers: { "retry-after": "30" },
      },
    });
    const err = await a.forge.searchCommits("x", opts, soon()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ForgeRateLimitedError);
    expect((err as ForgeRateLimitedError).retryAfterSec).toBe(30);
    const b = make({
      "/search": { status: 403, body: "{}", headers: { "x-ratelimit-remaining": "0" } },
    });
    await expect(b.forge.searchCommits("x", opts, soon())).rejects.toBeInstanceOf(
      ForgeRateLimitedError,
    );
    const c = make({ "/search": { status: 403, body: fixture("rate-limit.json") } });
    await expect(c.forge.searchCommits("x", opts, soon())).rejects.toBeInstanceOf(
      ForgeRateLimitedError,
    );
  });

  it("maps a refused token, a server error and a bad body to typed errors without the token", async () => {
    const a = make({ "/search": { status: 401, body: "{}" } }, "secret-token");
    await expect(a.forge.searchCommits("x", opts, soon())).rejects.toMatchObject({
      code: "Forbidden",
    });
    const b = make({ "/search": { status: 500, body: "boom" } }, "secret-token");
    await expect(b.forge.searchCommits("x", opts, soon())).rejects.toMatchObject({
      code: "Unreachable",
    });
    const c = make({ "/search": { body: "not json" } });
    await expect(c.forge.searchCommits("x", opts, soon())).rejects.toMatchObject({
      code: "Invalid",
    });
    const d = make({ "/search": { body: '{"items":[{"sha":1}]}' } });
    await expect(d.forge.searchCommits("x", opts, soon())).rejects.toMatchObject({
      code: "Invalid",
    });
    const err = await a.forge.searchCommits("x", opts, soon()).catch((e: Error) => e);
    expect(String((err as Error).message)).not.toContain("secret-token");
  });

  it("fails fast past the deadline and on a network error", async () => {
    const { forge } = make({});
    await expect(
      forge.getCommit("example/infra", "a", new Date(Date.now() - 1)),
    ).rejects.toMatchObject({
      code: "Unreachable",
    });
    const down = createGithubForge({
      baseUrl: "https://api.github.example.internal",
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof fetch,
    });
    await expect(down.getCommit("example/infra", "a", soon())).rejects.toMatchObject({
      code: "Unreachable",
    });
  });

  it("aborts a hanging call at the deadline", async () => {
    const hang = createGithubForge({
      baseUrl: "https://api.github.example.internal",
      fetch: ((_u: string, init?: RequestInit) =>
        new Promise((_res, rej) => {
          init?.signal?.addEventListener("abort", () =>
            rej(new DOMException("aborted", "TimeoutError")),
          );
        })) as unknown as typeof fetch,
    });
    const t = Date.now();
    await expect(
      hang.getCommit("example/infra", "a", new Date(Date.now() + 80)),
    ).rejects.toMatchObject({
      code: "Unreachable",
    });
    expect(Date.now() - t).toBeLessThan(500);
  });
});
